import "server-only";
import { and,eq,desc } from "drizzle-orm";
import { z } from "zod";
import {createHash} from "node:crypto";
import {assessmentSchema} from "@/integrations/napster/contracts";
import { withDatabase } from "@/integrations/database/transaction.server";
import { sessions,proposalRevisions,assessments,assessmentItems,researchFindings,sessionEvents,users,evaluationReports } from "@/integrations/database/schema";
import {readEndingState} from "../sessions/ending-state";
import {endingPolicy} from "@/config/ending-policy";
import {activeLimit} from "../sessions/meeting-clock";
import { evaluate,runtimeRubricSchema,proposalSchema } from "./engine";
import {protectEvidenceCoverage} from "./evidence-integrity";
import {semanticTitle} from "../sessions/title-policy";
export async function persistAssessment(ownerId:string,sessionId:string,expectedVersion:number,input:unknown,invocationId?:string,watchdogFallback=false){
 const inputHash=invocationId?createHash("sha256").update(JSON.stringify(assessmentSchema.parse(input))).digest("hex"):null;
 return withDatabase(db=>db.transaction(async tx=>{
 const [u]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(ownerId))).for("update");if(u?.status!=="active")throw Error("Account unavailable");
 const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,z.uuid().parse(sessionId)),eq(sessions.userId,z.uuid().parse(ownerId)))).for("update");
 if(s&&invocationId&&s.status==="active"&&activeLimit(s)>new Date()){const [prior]=await tx.select().from(sessionEvents).where(and(eq(sessionEvents.sessionId,s.id),eq(sessionEvents.providerEventId,invocationId)));if(prior){const p=prior.payload as {inputHash?:string;result?:ReturnType<typeof evaluate>};if(p.inputHash!==inputHash||!p.result)throw Error("Invocation conflict");return p.result;}}
 const pending=(s?.contextState as {pendingFinalAssessment?:{invocationId:string;inputHash:string|null;result:ReturnType<typeof evaluate>}}|undefined)?.pendingFinalAssessment;
 if(!s||s.status!=="active"||s.rowVersion!==expectedVersion||activeLimit(s)<=new Date()||!s.processingDeadlineAt||(!watchdogFallback&&s.processingDeadlineAt<=new Date())||(watchdogFallback&&(!pending||s.processingState!=="final_assessment"||s.currentStage!=="improvement"||s.processingDeadlineAt>new Date())))throw Error("Session unavailable or stale");
 if(!watchdogFallback&&pending&&pending.invocationId===invocationId){if(pending.inputHash!==inputHash)throw Error("Invocation conflict");return {...pending.result,retryRequired:true as const};}
 const phase=s.processingState==="initial_assessment"?"initial":s.processingState==="final_assessment"?"final":null;
 const ending=readEndingState(s.contextState),challenge=phase==="final"&&s.currentStage==="verdict"&&ending?.phase==="reassessment"&&endingPolicy(s.configSnapshot)?ending.challenge:null;
 if(!phase||s.currentStage!==(phase==="initial"?"pitch":"improvement")&&!challenge)throw Error("Assessment not permitted");
 const snapshot=z.object({rubric:runtimeRubricSchema}).parse(s.configSnapshot);
 if(snapshot.rubric.id!==s.rubricVersionId)throw Error("Rubric mismatch");
 const [revision]=await tx.select().from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,s.id),eq(proposalRevisions.revisionNo,phase==="initial"?0:1)));
 if(!revision)throw Error("Frozen proposal missing");proposalSchema.parse(revision.content);
 const [existing]=await tx.select().from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,phase))).orderBy(desc(assessments.revisionNo)).limit(1);
 if(existing&&!challenge)throw Error("Assessment already exists");
 if(challenge){const [published]=await tx.select({id:evaluationReports.id}).from(evaluationReports).where(eq(evaluationReports.sessionId,s.id));if(published||!existing?.finalizedAt||existing.revisionNo!==challenge.baseRevision)throw Error("Challenge revision unavailable");}
 const revisionNo=challenge?challenge.baseRevision+1:0;
 const evidence=await tx.select({id:researchFindings.id,relatedRubricItemIds:researchFindings.relatedRubricItemIds,sourceUrl:researchFindings.sourceUrl,verificationStatus:researchFindings.verificationStatus}).from(researchFindings).where(eq(researchFindings.sessionId,s.id));
 const allowed=new Set(evidence.filter(e=>z.object({assessmentEvidenceIds:z.array(z.uuid())}).parse(s.contextState).assessmentEvidenceIds.includes(e.id)).map(e=>e.id));
 const submitted=assessmentSchema.parse(watchdogFallback?{phase:"final",items:pending!.result.items}:input);
 // Validate membership, IDs and the submitted status before applying the conservative coverage guard.
 const validated=evaluate(submitted,snapshot.rubric,allowed);if(validated.phase!==phase)throw Error("Assessment phase mismatch");
 let result=validated;
 if(phase==="final"&&(s.configSnapshot as {providerMode?:string}).providerMode==="napster"){
  const [first]=await tx.select({id:assessments.id}).from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,"initial")));
  const prior=first?await tx.select({rubricItemId:assessmentItems.rubricItemId,status:assessmentItems.status,score:assessmentItems.score,rationale:assessmentItems.rationale,evidenceIds:assessmentItems.evidenceRefs}).from(assessmentItems).where(eq(assessmentItems.assessmentId,first.id)):[];
  const safePrior=prior.map(i=>({rubricItemId:i.rubricItemId,status:i.status as typeof submitted.items[number]["status"],score:i.score===null?null:Number(i.score),rationale:i.rationale,evidenceIds:z.array(z.uuid()).parse(i.evidenceIds??[])}));
  result=evaluate({...submitted,items:protectEvidenceCoverage(submitted.items,snapshot.rubric,safePrior,evidence.filter(e=>allowed.has(e.id)))},snapshot.rubric,allowed);
 }
 if(challenge&&existing){
  const prior=await tx.select().from(assessmentItems).where(eq(assessmentItems.assessmentId,existing.id));
  const priorItems=assessmentSchema.parse({phase:"final",items:prior.map(i=>({rubricItemId:i.rubricItemId,status:i.status,score:i.score===null?null:Number(i.score),rationale:i.rationale,evidenceIds:i.evidenceRefs}))}).items;
  const changed=result.items.map(item=>{
   const old=priorItems.find(i=>i.rubricItemId===item.rubricItemId);if(!old)throw Error("Previous assessment missing criterion");
   if(!challenge.rubricItemIds.includes(item.rubricItemId)||!submitted.items.some(i=>i.rubricItemId===item.rubricItemId))return old;
   // A correction may revise rationale. Any score/status change needs newly linked source evidence.
   if(item.score!==old.score||item.status!==old.status){const supported=evidence.some(f=>allowed.has(f.id)&&item.evidenceIds.includes(f.id)&&!old.evidenceIds.includes(f.id)&&!!f.sourceUrl&&Array.isArray(f.relatedRubricItemIds)&&f.relatedRubricItemIds.includes(item.rubricItemId));if(!supported)throw Error("Score change requires new criterion-linked evidence");}
   return item;
  });
  if(!changed.some(i=>{const old=priorItems.find(x=>x.rubricItemId===i.rubricItemId)!;return JSON.stringify(i)!==JSON.stringify(old);}))throw Error("No justified assessment revision");
  result=evaluate({phase:"final",items:changed},snapshot.rubric,allowed);
 }
 if(phase==="final"&&!challenge&&pending){const prior=new Map(pending.result.items.map(i=>[i.rubricItemId,i]));result=evaluate({phase,items:result.items.map(i=>{const old=prior.get(i.rubricItemId);return old?.score!=null?old:i.score===null&&old?old:i;})},snapshot.rubric,allowed);}
 if(phase==="final"&&!challenge&&!pending&&!watchdogFallback&&invocationId&&result.coverageBps<10000&&s.processingDeadlineAt.getTime()-Date.now()>=6000){await tx.update(sessions).set({contextState:{...s.contextState as object,pendingFinalAssessment:{invocationId,inputHash,result}},rowVersion:s.rowVersion+1,updatedAt:new Date()}).where(eq(sessions.id,s.id));return {...result,retryRequired:true as const};}
 const candidateTitle=invocationId&&!challenge&&(!s.title||s.title==="Idea evaluation")?semanticTitle(submitted.sessionTitle):null;
 const now=new Date();const [a]=await tx.insert(assessments).values({sessionId:s.id,rubricVersionId:s.rubricVersionId,proposalRevisionId:revision.id,phase,revisionNo,challenge:challenge?{...challenge,reassessmentReason:(s.contextState as {challengeReassessmentReason?:string}).challengeReassessmentReason??"",previousAssessmentId:existing!.id}:null,status:result.status,score:result.score?.toFixed(2),coverageBps:result.coverageBps,verdictCode:result.verdict,attemptCount:pending&&!watchdogFallback?2:1,finalizedAt:now}).returning();
 await tx.insert(assessmentItems).values(result.items.map(i=>({assessmentId:a.id,rubricVersionId:s.rubricVersionId,rubricItemId:i.rubricItemId,status:i.status,score:i.score?.toFixed(2),rationale:i.rationale,evidenceRefs:i.evidenceIds})));
 await tx.insert(sessionEvents).values({sessionId:s.id,sequence:s.nextTimelineSequence,eventType:challenge?"challenge_assessment_completed":phase+"_assessment_completed",stage:s.currentStage,processingState:s.processingState,idempotencyKey:"assessment:"+phase+(revisionNo?":"+revisionNo:""),providerEventId:invocationId,payload:{assessmentId:a.id,revisionNo,coverageBps:result.coverageBps,...(invocationId?{inputHash,result}:{})},occurredAt:now});
 await tx.update(sessions).set({...(candidateTitle?{title:candidateTitle}:{}),contextState:{...s.contextState as object,pendingFinalAssessment:null,...(candidateTitle?{titleRevision:{count:1,lastUserAt:now.getTime()},titleSource:"assessment_metadata"}:{})},rowVersion:s.rowVersion+1,nextTimelineSequence:s.nextTimelineSequence+1n,updatedAt:now}).where(eq(sessions.id,s.id));
 return result;
 }));
}
