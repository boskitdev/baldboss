import "server-only";
import { and,eq } from "drizzle-orm";
import { z } from "zod";
import {createHash} from "node:crypto";
import {assessmentSchema} from "@/integrations/napster/contracts";
import { withDatabase } from "@/integrations/database/transaction.server";
import { sessions,proposalRevisions,assessments,assessmentItems,researchFindings,sessionEvents,users } from "@/integrations/database/schema";
import {activeLimit} from "../sessions/meeting-clock";
import { evaluate,runtimeRubricSchema,proposalSchema } from "./engine";
import {protectEvidenceCoverage} from "./evidence-integrity";
export async function persistAssessment(ownerId:string,sessionId:string,expectedVersion:number,input:unknown,invocationId?:string){
 const inputHash=invocationId?createHash("sha256").update(JSON.stringify(assessmentSchema.parse(input))).digest("hex"):null;
 return withDatabase(db=>db.transaction(async tx=>{
 const [u]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(ownerId))).for("update");if(u?.status!=="active")throw Error("Account unavailable");
 const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,z.uuid().parse(sessionId)),eq(sessions.userId,z.uuid().parse(ownerId)))).for("update");
 if(s&&invocationId&&s.status==="active"&&activeLimit(s)>new Date()){const [prior]=await tx.select().from(sessionEvents).where(and(eq(sessionEvents.sessionId,s.id),eq(sessionEvents.providerEventId,invocationId)));if(prior){const p=prior.payload as {inputHash?:string;result?:ReturnType<typeof evaluate>};if(p.inputHash!==inputHash||!p.result)throw Error("Invocation conflict");return p.result;}}
 if(!s||s.status!=="active"||s.rowVersion!==expectedVersion||activeLimit(s)<=new Date()||!s.processingDeadlineAt||s.processingDeadlineAt<=new Date())throw Error("Session unavailable or stale");
 const phase=s.processingState==="initial_assessment"?"initial":s.processingState==="final_assessment"?"final":null;
 if(!phase||s.currentStage!==(phase==="initial"?"pitch":"improvement"))throw Error("Assessment not permitted");
 const snapshot=z.object({rubric:runtimeRubricSchema}).parse(s.configSnapshot);
 if(snapshot.rubric.id!==s.rubricVersionId)throw Error("Rubric mismatch");
 const [revision]=await tx.select().from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,s.id),eq(proposalRevisions.revisionNo,phase==="initial"?0:1)));
 if(!revision)throw Error("Frozen proposal missing");proposalSchema.parse(revision.content);
 const [existing]=await tx.select().from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,phase)));
 if(existing)throw Error("Assessment already exists");
 const evidence=await tx.select({id:researchFindings.id,relatedRubricItemIds:researchFindings.relatedRubricItemIds,sourceUrl:researchFindings.sourceUrl,verificationStatus:researchFindings.verificationStatus}).from(researchFindings).where(eq(researchFindings.sessionId,s.id));
 const allowed=new Set(evidence.filter(e=>z.object({assessmentEvidenceIds:z.array(z.uuid())}).parse(s.contextState).assessmentEvidenceIds.includes(e.id)).map(e=>e.id));
 const submitted=assessmentSchema.parse(input);
 // Validate membership, IDs and the submitted status before applying the conservative coverage guard.
 const validated=evaluate(submitted,snapshot.rubric,allowed);if(validated.phase!==phase)throw Error("Assessment phase mismatch");
 let result=validated;
 if(phase==="final"&&(s.configSnapshot as {providerMode?:string}).providerMode==="napster"){
  const [first]=await tx.select({id:assessments.id}).from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,"initial")));
  const prior=first?await tx.select({rubricItemId:assessmentItems.rubricItemId,status:assessmentItems.status,evidenceIds:assessmentItems.evidenceRefs}).from(assessmentItems).where(eq(assessmentItems.assessmentId,first.id)):[];
  const safePrior=prior.map(i=>({rubricItemId:i.rubricItemId,status:i.status as typeof submitted.items[number]["status"],evidenceIds:z.array(z.uuid()).parse(i.evidenceIds??[])}));
  result=evaluate({...submitted,items:protectEvidenceCoverage(submitted.items,snapshot.rubric,safePrior,evidence.filter(e=>allowed.has(e.id)))},snapshot.rubric,allowed);
 }
 const now=new Date();const [a]=await tx.insert(assessments).values({sessionId:s.id,rubricVersionId:s.rubricVersionId,proposalRevisionId:revision.id,phase,status:result.status,score:result.score?.toFixed(2),coverageBps:result.coverageBps,verdictCode:result.verdict,attemptCount:1,finalizedAt:now}).returning();
 await tx.insert(assessmentItems).values(result.items.map(i=>({assessmentId:a.id,rubricVersionId:s.rubricVersionId,rubricItemId:i.rubricItemId,status:i.status,score:i.score?.toFixed(2),rationale:i.rationale,evidenceRefs:i.evidenceIds})));
 await tx.insert(sessionEvents).values({sessionId:s.id,sequence:s.nextTimelineSequence,eventType:phase+"_assessment_completed",stage:s.currentStage,processingState:s.processingState,idempotencyKey:"assessment:"+phase,providerEventId:invocationId,payload:{assessmentId:a.id,coverageBps:result.coverageBps,...(invocationId?{inputHash,result}:{})},occurredAt:now});
 await tx.update(sessions).set({rowVersion:s.rowVersion+1,nextTimelineSequence:s.nextTimelineSequence+1n,updatedAt:now}).where(eq(sessions.id,s.id));
 return result;
 }));
}
