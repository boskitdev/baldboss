import "server-only";
import {and,eq} from "drizzle-orm";
import {z} from "zod";
import {getDatabase} from "@/integrations/database/client.server";
import {sessions,users} from "@/integrations/database/schema";
import {parseTool,toolRegistry} from "@/integrations/napster/tool-contracts";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
import {persistAssessment} from "@/modules/evaluation/persistence.server";
import {recordResearch,proposeChange,updateContext} from "./lifecycle.server";
import {finalizeReport} from "@/modules/reports/report.server";
type Binding={ownerId:string;sessionId:string;connectionId:string};
// No public route calls this. A verified provider callback must resolve the binding server-side.
// Until provider callback authentication is validated, only isolated fixtures may invoke it.
export async function executeBoundTool(binding:Binding,name:string,args:unknown,expectedVersion:number,invocationId:string){
 if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||process.env.BALDBOSS_RUN_DB_TESTS!=="1")throw Error("Provider tool callback gate closed");
 z.uuid().parse(binding.ownerId);z.uuid().parse(binding.sessionId);z.string().min(1).max(100).parse(invocationId);
 const parsed=parseTool(name,args);const db=getDatabase();
 const [s]=await db.select().from(sessions).where(and(eq(sessions.id,binding.sessionId),eq(sessions.userId,binding.ownerId),eq(sessions.providerConnectionId,binding.connectionId)));
 const [u]=await db.select().from(users).where(eq(users.id,binding.ownerId));
 if(!s||u?.status!=="active"||s.status!=="active"||s.rowVersion!==expectedVersion||s.expiresAt<=new Date()||(s.configSnapshot as {providerMode?:string}).providerMode!=="isolated-test")throw Error("Untrusted or stale provider binding");
 const rubric=runtimeRubricSchema.parse((s.configSnapshot as {rubric:unknown}).rubric),key="tool:"+invocationId;
 switch(name){
 case "get_session_state":return {stage:s.currentStage,processing:s.processingState,rowVersion:s.rowVersion,contextState:s.contextState,deadline:s.expiresAt.toISOString()};
 case "get_evaluation_rubric":return rubric;
 case "update_context":{const v=toolRegistry.update_context.parse(parsed);return {rowVersion:(await updateContext(binding.ownerId,s.id,expectedVersion,key,v.key,v.value)).rowVersion};}
 case "record_evidence":return {rowVersion:(await recordResearch(binding.ownerId,s.id,expectedVersion,key,parsed)).rowVersion};
 case "submit_assessment":return persistAssessment(binding.ownerId,s.id,expectedVersion,parsed);
 case "propose_change":{const v=toolRegistry.propose_change.parse(parsed);const r=await proposeChange(binding.ownerId,s.id,expectedVersion,key,{fieldKey:v.fieldKey,beforeValue:v.before,afterValue:v.after,origin:"boss",kind:"revision",rubricItemIds:v.rubricItemIds});return {contributionId:r.contribution.id,rowVersion:r.session.rowVersion};}
 case "request_stage_transition":return {accepted:false,reason:"Server must freeze proposal and evidence before transition"};
 case "request_stage_extension":case "resolve_change":throw Error("Explicit user action required");
 case "finalize_review":return {reportId:(await finalizeReport(binding.ownerId,s.id)).id};
 case "focus_review_panel":{const v=toolRegistry.focus_review_panel.parse(parsed);if(!rubric.items.some(i=>i.id===v.rubricItemId))throw Error("Foreign rubric item");return {rubricItemId:v.rubricItemId};}
 default:throw Error("Unsupported tool");
 }
}
