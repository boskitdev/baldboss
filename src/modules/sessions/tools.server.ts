import "server-only";
import {and,eq,asc} from "drizzle-orm";
import {z} from "zod";
import {getDatabase} from "@/integrations/database/client.server";
import {sessions,users,proposalRevisions,researchFindings,evaluationReports,auditLogs} from "@/integrations/database/schema";
import {parseTool,toolRegistry} from "@/integrations/napster/tool-contracts";
import {contextChecklist} from "./context-checklist";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
import {persistAssessment} from "@/modules/evaluation/persistence.server";
import {recordResearch,proposeChange,updateContext,storePitchCandidate,freezePitch} from "./lifecycle.server";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
import {providerToolCall,normalizeProviderArguments} from "@/integrations/napster/tool-auth";
import {enterImprovement,enterVerdict} from "./lifecycle.server";
import {activeLimit,clockPolicy} from "./meeting-clock";
import {isSmoke} from "./controlled-policy";
import {finalizeReport} from "@/modules/reports/report.server";
type Binding={ownerId:string;sessionId:string;connectionId:string};
// No public route calls this. A verified provider callback must resolve the binding server-side.
// Until provider callback authentication is validated, only isolated fixtures may invoke it.
export async function executeBoundTool(binding:Binding,name:string,args:unknown,expectedVersion:number,invocationId:string){
 if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||process.env.BALDBOSS_RUN_DB_TESTS!=="1")throw Error("Provider tool callback gate closed");
 return dispatchBoundTool(binding,name,args,expectedVersion,invocationId,false);
}
// Only the dedicated authenticated provider route may call this entry point.
export async function executeAuthenticatedProviderTool(raw:unknown){const started=Date.now(),call=providerToolCall.parse(raw),id=call.metadata.tags.baldbossSession;const db=getDatabase();const [s]=await db.select().from(sessions).where(eq(sessions.id,id));if(s&&s.providerConnectionId&&s.status==="pending"&&s.budgetPool==="reserve"&&Object.hasOwn(toolRegistry,call.name)){try{await db.insert(auditLogs).values({actorType:"system",action:"provider-tool-rejected",resourceType:"session",resourceId:id,requestId:call.call_id,redactedChanges:{name:call.name,reason:"server_pending"},outcome:"rejected"});}catch{/* diagnostic never bypasses active-state guard */}}
 if(!s||!s.providerConnectionId||s.status!=="active"||s.budgetPool!=="reserve"||(s.configSnapshot as {providerMode?:string}).providerMode!=="napster"||activeLimit(s)<=new Date())throw Error("Provider session unavailable");if(isSmoke(s.configSnapshot)&&!(clockPolicy(s.configSnapshot)?["get_session_state","get_evaluation_rubric","update_context","record_evidence","request_stage_transition"]:["get_session_state","get_evaluation_rubric"]).includes(call.name))throw Error("Integration test tool unavailable");const observed=await getNapsterReadClient().getSession(s.providerConnectionId);if(observed.status!=="started"||observed.tags?.baldbossSession!==id)throw Error("Provider binding unverified");const result=await dispatchBoundTool({ownerId:s.userId,sessionId:id,connectionId:s.providerConnectionId},call.name,normalizeProviderArguments(call.name,call.arguments),s.rowVersion,call.call_id,true);
 try{await db.insert(auditLogs).values({actorType:"system",action:"provider-tool-invoked",resourceType:"session",resourceId:id,requestId:call.call_id,redactedChanges:{name:call.name,connectionId:s.providerConnectionId,callbackElapsedMs:Date.now()-started},outcome:"success"});}catch{/* application action succeeded; evidence logging failure is not a reason to replay it */}
 return result;}
async function dispatchBoundTool(binding:Binding,name:string,args:unknown,expectedVersion:number,invocationId:string,trusted:boolean){
 z.uuid().parse(binding.ownerId);z.uuid().parse(binding.sessionId);z.string().min(1).max(100).parse(invocationId);
 const parsed=parseTool(name,args);const db=getDatabase();
 const [s]=await db.select().from(sessions).where(and(eq(sessions.id,binding.sessionId),eq(sessions.userId,binding.ownerId),eq(sessions.providerConnectionId,binding.connectionId)));
 const [u]=await db.select().from(users).where(eq(users.id,binding.ownerId));
 if(!s||u?.status!=="active"||s.status!=="active"||s.rowVersion!==expectedVersion||activeLimit(s)<=new Date()||(s.configSnapshot as {providerMode?:string}).providerMode!==(trusted?"napster":"isolated-test"))throw Error("Untrusted or stale provider binding");
 const rubric=runtimeRubricSchema.parse((s.configSnapshot as {rubric:unknown}).rubric),key="tool:"+invocationId;
 switch(name){
 case "get_session_state":{const revisions=await db.select({kind:proposalRevisions.kind,content:proposalRevisions.content}).from(proposalRevisions).where(eq(proposalRevisions.sessionId,s.id)).orderBy(asc(proposalRevisions.revisionNo));const all=await db.select({id:researchFindings.id,claim:researchFindings.claim,summary:researchFindings.summary,sourceUrl:researchFindings.sourceUrl,sourceTitle:researchFindings.sourceTitle,verificationStatus:researchFindings.verificationStatus}).from(researchFindings).where(eq(researchFindings.sessionId,s.id));const frozen=(s.contextState as {assessmentEvidenceIds?:string[]}).assessmentEvidenceIds;const evidence=s.processingState==="initial_assessment"||s.processingState==="final_assessment"?all.filter(e=>frozen?.includes(e.id)):all;return {revisions,evidence,stage:s.currentStage,processing:s.processingState,rowVersion:s.rowVersion,contextState:{collected:(s.contextState as {collected?:unknown}).collected??{},statuses:contextChecklist(rubric,s.contextState),workingProposal:(s.contextState as {pitchCandidate?:unknown}).pitchCandidate??null,pitchCapturePending:(s.contextState as {pitchCapturePending?:boolean}).pitchCapturePending===true},deadline:activeLimit(s).toISOString()};}
 case "get_evaluation_rubric":return rubric;
 case "update_context":{const v=toolRegistry.update_context.parse(parsed);return {rowVersion:(await updateContext(binding.ownerId,s.id,expectedVersion,key,v.key,v.value,v.state??"collected")).rowVersion};}
 case "record_evidence":if(trusted&&!(s.configSnapshot as {boss?:{research?:{enabled?:boolean}}}).boss?.research?.enabled)throw Error("Research disabled");return {rowVersion:(await recordResearch(binding.ownerId,s.id,expectedVersion,key,parsed)).rowVersion};
 case "submit_assessment":{const result=await persistAssessment(binding.ownerId,s.id,expectedVersion,parsed,trusted?invocationId:undefined);if(trusted){const [fresh]=await db.select().from(sessions).where(eq(sessions.id,s.id));if(result.phase==="initial"&&(result.status==="complete"||result.status==="partial"&&result.coverageBps>0)&&fresh.processingState==="initial_assessment")await enterImprovement(binding.ownerId,s.id,fresh.rowVersion,"assessment-transition:"+invocationId);else if(result.phase==="final"&&fresh.processingState==="final_assessment"){await finalizeReport(binding.ownerId,s.id);await enterVerdict(binding.ownerId,s.id,fresh.rowVersion,"assessment-transition:"+invocationId);}}return result;}
 case "propose_change":{const v=toolRegistry.propose_change.parse(parsed);const r=await proposeChange(binding.ownerId,s.id,expectedVersion,key,{fieldKey:v.fieldKey,beforeValue:v.before,afterValue:v.after,origin:"boss",kind:"revision",rubricItemIds:v.rubricItemIds});return {contributionId:r.contribution.id,rowVersion:r.session.rowVersion};}
 case "request_stage_transition":{const v=toolRegistry.request_stage_transition.parse(parsed);if(trusted&&v.proposal&&s.currentStage==="pitch"&&s.processingState==="initial_assessment"&&(s.contextState as {pitchCapturePending?:boolean}).pitchCapturePending===true){const next=await freezePitch(binding.ownerId,s.id,expectedVersion,key,v.proposal);return {accepted:true,proposalFrozen:true,rowVersion:next.rowVersion,reason:"Original frozen. Submit the initial assessment now, using unknown for missing context."};}if(trusted&&v.proposal&&s.currentStage==="pitch"&&s.processingState==="idle"){const next=await storePitchCandidate(binding.ownerId,s.id,expectedVersion,key,v.proposal);return {accepted:false,candidateStored:true,rowVersion:next.rowVersion,reason:"Candidate saved. Wait for user-confirmed freeze or server deadline."};}return {accepted:false,reason:"Server must freeze proposal and evidence before transition"};}
 case "request_stage_extension":case "resolve_change":throw Error("Explicit user action required");
 case "finalize_review":{if(s.currentStage!=="verdict")throw Error("Report not ready; server owns finalization");const [report]=await db.select({id:evaluationReports.id}).from(evaluationReports).where(eq(evaluationReports.sessionId,s.id));if(!report)throw Error("Report unavailable");return {reportId:report.id};}
 case "focus_review_panel":{const v=toolRegistry.focus_review_panel.parse(parsed);if(!rubric.items.some(i=>i.id===v.rubricItemId))throw Error("Foreign rubric item");return {rubricItemId:v.rubricItemId};}
 default:throw Error("Unsupported tool");
 }
}
