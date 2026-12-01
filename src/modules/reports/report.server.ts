import "server-only";
import {currentAssessment} from "@/modules/evaluation/current-assessment";
import {and,eq,asc,desc,sql} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {sessions,proposalRevisions,assessments,assessmentItems,contributions,researchFindings,evaluationReports,sessionEvents} from "@/integrations/database/schema";
import {endingPolicy} from "@/config/ending-policy";
import {runtimeRubricSchema,proposalSchema,evaluate,compareEvaluations,type Evaluation} from "@/modules/evaluation/engine";
export async function finalizeReport(ownerId:string,sessionId:string){
 return withDatabase(db=>db.transaction(async tx=>{
 const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,z.uuid().parse(sessionId)),eq(sessions.userId,z.uuid().parse(ownerId)))).for("update");if(!s)throw Error("Session unavailable");
 const [previous]=await tx.select().from(evaluationReports).where(eq(evaluationReports.sessionId,s.id));if(previous)return previous;
 if(endingPolicy(s.configSnapshot)&&s.status!=="ending")throw Error("Report publication awaits meeting ending");
 if(!["active","ending"].includes(s.status)||!["final_assessment","finalizing","initial_assessment"].includes(s.processingState))throw Error("Report not ready");
 const config=z.object({boss:z.object({name:z.string(),configRevision:z.number().int()}),rubric:runtimeRubricSchema}).parse(s.configSnapshot);
 const revisions=await tx.select().from(proposalRevisions).where(eq(proposalRevisions.sessionId,s.id)).orderBy(asc(proposalRevisions.revisionNo));
 const original=revisions.find(x=>x.revisionNo===0),revised=revisions.find(x=>x.revisionNo===1);
 let rows=await tx.select().from(assessments).where(eq(assessments.sessionId,s.id)).orderBy(desc(assessments.revisionNo));
 const evidence=await tx.select().from(researchFindings).where(eq(researchFindings.sessionId,s.id));const allowed=new Set(evidence.map(e=>e.id));
 // A previously validated native submission remains usable if the meeting closes before its one retry.
 const pending=(s.contextState as {pendingFinalAssessment?:{result:Evaluation};assessmentEvidenceIds?:string[]}).pendingFinalAssessment;
 if(s.status==="ending"&&pending&&revised&&!rows.some(a=>a.phase==="final")){const frozen=new Set((s.contextState as {assessmentEvidenceIds?:string[]}).assessmentEvidenceIds??[]);const candidate=evaluate({phase:"final",items:pending.result.items},config.rubric,new Set(evidence.filter(e=>frozen.has(e.id)).map(e=>e.id)));const now=new Date();const [saved]=await tx.insert(assessments).values({sessionId:s.id,rubricVersionId:config.rubric.id,proposalRevisionId:revised.id,phase:"final",revisionNo:0,status:candidate.status,score:candidate.score?.toFixed(2),coverageBps:candidate.coverageBps,verdictCode:candidate.verdict,attemptCount:1,finalizedAt:now}).returning();await tx.insert(assessmentItems).values(candidate.items.map(i=>({assessmentId:saved.id,rubricVersionId:config.rubric.id,rubricItemId:i.rubricItemId,status:i.status,score:i.score?.toFixed(2),rationale:i.rationale,evidenceRefs:i.evidenceIds})));await tx.insert(sessionEvents).values({sessionId:s.id,sequence:s.nextTimelineSequence,eventType:"final_assessment_completed",stage:s.currentStage,processingState:s.processingState,idempotencyKey:"assessment:final",payload:{assessmentId:saved.id,revisionNo:0,coverageBps:candidate.coverageBps,source:"validated_preclosure_submission"},occurredAt:now});await tx.update(sessions).set({contextState:{...s.contextState as object,pendingFinalAssessment:null},nextTimelineSequence:s.nextTimelineSequence+1n,rowVersion:s.rowVersion+1,updatedAt:now}).where(eq(sessions.id,s.id));rows=[saved,...rows];}
 async function read(phase:"initial"|"final"):Promise<{id:string;result:Evaluation}|null>{
 const a=currentAssessment(rows,phase);if(!a||!a.finalizedAt||!["complete","partial"].includes(a.status))return null;
 if(a.rubricVersionId!==config.rubric.id||a.proposalRevisionId!==(phase==="initial"?original?.id:revised?.id))throw Error("Assessment reference mismatch");
 const items=await tx.select().from(assessmentItems).where(eq(assessmentItems.assessmentId,a.id));
 const result=evaluate({phase,items:items.map(i=>({rubricItemId:i.rubricItemId,status:i.status,score:i.score===null?null:Number(i.score),rationale:i.rationale,evidenceIds:i.evidenceRefs}))},config.rubric,allowed);
 if(result.coverageBps!==a.coverageBps||result.score!==(a.score===null?null:Number(a.score))||result.verdict!==a.verdictCode)throw Error("Assessment integrity failure");return {id:a.id,result};
 }
 const initial=await read("initial"),final=await read("final");
 if(s.processingState==="final_assessment"&&!final&&(!s.processingDeadlineAt||s.processingDeadlineAt>new Date()))throw Error("Final assessment pending");
 if(s.processingState==="initial_assessment"&&(!s.processingDeadlineAt||s.processingDeadlineAt>new Date()))throw Error("Initial assessment pending");
 const delta=initial&&final?compareEvaluations(initial.result,final.result):null;
 const accepted=await tx.select({fieldKey:contributions.fieldKey,beforeValue:sql<string>`${contributions.beforeValue}::text`,afterValue:sql<string>`${contributions.afterValue}::text`,origin:contributions.origin,kind:contributions.kind,appliedRevisionId:contributions.appliedRevisionId}).from(contributions).where(and(eq(contributions.sessionId,s.id),eq(contributions.status,"accepted")));
 const privateRecoveredPitch=(s.contextState as {pitchRecovery?:{privateCapture?:boolean}}).pitchRecovery?.privateCapture===true;const report={sessionTitle:s.title,privateRecoveredPitch,finalRevision:currentAssessment(rows,"final")?.revisionNo??0,boss:config.boss,rubric:{id:config.rubric.id,name:config.rubric.name,items:config.rubric.items.map(i=>({id:i.id,name:i.name,weightBps:i.weightBps,criterionVersionId:i.criterionVersionId}))},original:original?proposalSchema.parse(original.content):null,revised:revised?proposalSchema.parse(revised.content):null,initial:initial?.result??null,final:final?.result??null,comparison:delta,verdict:final?.result.verdict??null,contributions:config.rubric.reportConfig.includeContributions?accepted.filter(c=>c.appliedRevisionId===revised?.id).map(c=>({field:c.fieldKey,before:c.beforeValue===null?null:JSON.parse(c.beforeValue),after:c.afterValue===null?null:JSON.parse(c.afterValue),origin:c.origin,kind:c.kind})):[],research:config.rubric.reportConfig.includeSources?evidence.map(e=>({id:e.id,claim:e.claim,summary:e.summary,sourceUrl:e.sourceUrl,sourceTitle:e.sourceTitle,retrievedAt:e.retrievedAt?.toISOString()??null,verificationStatus:e.verificationStatus})):[],methodology:"Official scores follow pinned rubric coverage and missing-criterion policies. Provisional scores use only scored weights; unknown criteria are not zero. Aggregate delta uses only criteria scored in both assessments; source URLs are not verification."+(privateRecoveredPitch?" Original recovered from bounded private spoken observations; not verified evidence or a model-confirmed proposal. Sharing is disabled.":"")};
 const [out]=await tx.insert(evaluationReports).values({sessionId:s.id,initialAssessmentId:initial?.id,finalAssessmentId:final?.id,status:initial?.result.status==="complete"&&final?.result.status==="complete"?"complete":"partial",snapshot:report,finalizedAt:new Date()}).returning();return out;
 }));
}
