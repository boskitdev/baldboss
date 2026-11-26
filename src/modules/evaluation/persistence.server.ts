import "server-only";
import { and,eq } from "drizzle-orm";
import { z } from "zod";
import { withDatabase } from "@/integrations/database/transaction.server";
import { sessions,proposalRevisions,assessments,assessmentItems,researchFindings,sessionEvents,users } from "@/integrations/database/schema";
import { evaluate,runtimeRubricSchema,proposalSchema } from "./engine";
export async function persistAssessment(ownerId:string,sessionId:string,expectedVersion:number,input:unknown){
 return withDatabase(db=>db.transaction(async tx=>{
 const [u]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(ownerId))).for("update");if(u?.status!=="active")throw Error("Account unavailable");
 const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,z.uuid().parse(sessionId)),eq(sessions.userId,z.uuid().parse(ownerId)))).for("update");
 if(!s||s.status!=="active"||s.rowVersion!==expectedVersion||s.expiresAt<=new Date()||!s.processingDeadlineAt||s.processingDeadlineAt<=new Date())throw Error("Session unavailable or stale");
 const phase=s.processingState==="initial_assessment"?"initial":s.processingState==="final_assessment"?"final":null;
 if(!phase||s.currentStage!==(phase==="initial"?"pitch":"improvement"))throw Error("Assessment not permitted");
 const snapshot=z.object({rubric:runtimeRubricSchema}).parse(s.configSnapshot);
 if(snapshot.rubric.id!==s.rubricVersionId)throw Error("Rubric mismatch");
 const [revision]=await tx.select().from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,s.id),eq(proposalRevisions.revisionNo,phase==="initial"?0:1)));
 if(!revision)throw Error("Frozen proposal missing");proposalSchema.parse(revision.content);
 const [existing]=await tx.select().from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,phase)));
 if(existing)throw Error("Assessment already exists");
 const evidence=await tx.select({id:researchFindings.id}).from(researchFindings).where(eq(researchFindings.sessionId,s.id));
 const allowed=new Set(evidence.filter(e=>z.object({assessmentEvidenceIds:z.array(z.uuid())}).parse(s.contextState).assessmentEvidenceIds.includes(e.id)).map(e=>e.id));
 const result=evaluate(input,snapshot.rubric,allowed);if(result.phase!==phase)throw Error("Assessment phase mismatch");
 const now=new Date();const [a]=await tx.insert(assessments).values({sessionId:s.id,rubricVersionId:s.rubricVersionId,proposalRevisionId:revision.id,phase,status:result.status,score:result.score?.toFixed(2),coverageBps:result.coverageBps,verdictCode:result.verdict,attemptCount:1,finalizedAt:now}).returning();
 await tx.insert(assessmentItems).values(result.items.map(i=>({assessmentId:a.id,rubricVersionId:s.rubricVersionId,rubricItemId:i.rubricItemId,status:i.status,score:i.score?.toFixed(2),rationale:i.rationale,evidenceRefs:i.evidenceIds})));
 await tx.insert(sessionEvents).values({sessionId:s.id,sequence:s.nextTimelineSequence,eventType:phase+"_assessment_completed",stage:s.currentStage,processingState:s.processingState,idempotencyKey:"assessment:"+phase,payload:{assessmentId:a.id,coverageBps:result.coverageBps},occurredAt:now});
 await tx.update(sessions).set({rowVersion:s.rowVersion+1,nextTimelineSequence:s.nextTimelineSequence+1n,updatedAt:now}).where(eq(sessions.id,s.id));
 return result;
 }));
}
