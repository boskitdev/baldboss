import "server-only";
import {randomUUID} from "node:crypto";
import {and,eq,inArray} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {appConfig,sessions,users,usageLedger,sessionMessages,sessionEvents,auditLogs} from "@/integrations/database/schema";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
import {verifyClearProviderInventory} from "@/integrations/napster/inventory";
import {planFinalHistory} from "./final-history";
import {NapsterError} from "@/integrations/napster/rest-core";
import {verifiedSettlement,sessionSchema} from "@/integrations/napster/contracts";
import {deadlineJob,stageBoundaryJob,schedulerPublishDiagnostic,type DeadlineJob} from "@/integrations/scheduler/qstash";
import {publishAccounted} from "@/integrations/scheduler/accounting.server";
import {schedulerLedger,closeScheduler} from "@/integrations/scheduler/accounting";
import {getPinnedAgentId} from "@/modules/bosses/configuration";
import {meetingPolicySchema} from "@/config/policies";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
import {finalizeReport} from "@/modules/reports/report.server";
import {controlledReady,supervisedSnapshotAllowed,isSmoke} from "./controlled-policy";
import {reservationPolicy,unfinishedStatuses} from "./admission";
type Session=typeof sessions.$inferSelect;
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];
const liveSchema=z.object({generation:z.uuid(),deadline:z.number().int().positive(),phase:z.enum(["scheduling","creating","bound","unknown"]),scheduleId:z.string().optional(),leaseUntil:z.number().optional()});
function state(s:Session){return liveSchema.safeParse((s.contextState as {live?:unknown}).live);}
function livePatch(s:Session,live:z.infer<typeof liveSchema>){return {contextState:{...s.contextState as object,live},updatedAt:new Date(),rowVersion:s.rowVersion+1};}
function napster(s:Session){return s.budgetPool==="reserve"&&(s.configSnapshot as {providerMode?:string}).providerMode==="napster";}
async function locked(tx:Tx,id:string,owner?:string){const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");const [base]=await tx.select({userId:sessions.userId}).from(sessions).where(eq(sessions.id,id));if(!g||!base||owner&&owner!==base.userId)throw Error("Session unavailable");const [u]=await tx.select().from(users).where(eq(users.id,base.userId)).for("update");const [s]=await tx.select().from(sessions).where(eq(sessions.id,id)).for("update");if(!u||!s||!napster(s))throw Error("Session unavailable");return {g,u,s};}
async function settle(id:string,connectionId:string|null,actualSeconds:number,cost:bigint,closedAt:Date|null,observed?:z.infer<typeof sessionSchema>){
 return withDatabase(db=>db.transaction(async tx=>{const {g,u,s}=await locked(tx,id);if(s.reconciledAt)return;if(s.status!=="ending"||s.providerConnectionId!==connectionId)throw Error("Settlement binding changed");
 if(connectionId&&!closedAt||!connectionId&&(actualSeconds||cost!==0n)||!Number.isSafeInteger(actualSeconds)||actualSeconds<0||cost<0n||u.reservedSeconds<s.reservedSeconds||g.reserveReservedMicrousd<s.reservedCostMicrousd)throw Error("Settlement unresolved");
 const historyStatus=observed?.historyIssue??"not_available";
 if(actualSeconds||cost)await tx.insert(usageLedger).values({userId:u.id,sessionId:id,entryType:"charge",chargedDeltaSeconds:actualSeconds,chargedDeltaMicrousd:cost,budgetPool:"reserve",idempotencyKey:"charge:"+id,reasonCode:"provider_finalized",reason:"Finalized provider usage",providerReference:connectionId});
 if(s.reservedSeconds||s.reservedCostMicrousd)await tx.insert(usageLedger).values({userId:u.id,sessionId:id,entryType:"release",reservedDeltaSeconds:-s.reservedSeconds,reservedDeltaMicrousd:-s.reservedCostMicrousd,budgetPool:"reserve",idempotencyKey:"release:"+id,reasonCode:"provider_finalized",reason:"Release resolved reservation"});
 await tx.update(users).set({reservedSeconds:u.reservedSeconds-s.reservedSeconds,chargedSeconds:u.chargedSeconds+actualSeconds,updatedAt:new Date()}).where(eq(users.id,u.id));
 let usagePolicy=g.usagePolicy;try{usagePolicy={...g.usagePolicy as object,schedulerAccounting:closeScheduler(schedulerLedger(g.usagePolicy),id)};}catch{console.warn("BALDBOSS_SCHEDULER_SETTLEMENT_DEFERRED",{sessionId:id});}
 await tx.update(appConfig).set({usagePolicy,reserveReservedMicrousd:g.reserveReservedMicrousd-s.reservedCostMicrousd,reserveChargedMicrousd:g.reserveChargedMicrousd+cost,updatedAt:new Date()}).where(eq(appConfig.id,"global"));
 await tx.update(sessions).set({status:connectionId?"completed":"cancelled",processingState:"finalizing",contextState:{...s.contextState as object,...((s.contextState as {readyConfirmedAt?:string}).readyConfirmedAt?{}:s.startedAt?{readyConfirmedAt:s.startedAt.toISOString()}:{}),historyStatus},reservedSeconds:0,reservedCostMicrousd:0n,consumedSeconds:actualSeconds,chargedCostMicrousd:cost,providerClosedAt:closedAt,startedAt:observed?.startedAt&&observed.startedAt>0?new Date(observed.startedAt*1000):s.startedAt,reconciledAt:new Date(),endedAt:closedAt??new Date(),rowVersion:s.rowVersion+1}).where(eq(sessions.id,id));
 }));
}
export async function issueControlledConnection(owner:string,id:string){
 
 const claim=await withDatabase(db=>db.transaction(async tx=>{const {g,u,s}=await locked(tx,id,owner);if(!controlledReady(g.usagePolicy,u.clerkUserId,s.bossId)||!supervisedSnapshotAllowed(s.configSnapshot,g.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)||u.status!=="active"||s.status!=="pending"||s.expiresAt.getTime()-Date.now()<20000||state(s).success||s.providerConnectionId)throw Error("Connection already attempted or unavailable");
 const job={sessionId:id,generation:randomUUID(),deadline:Math.floor(s.expiresAt.getTime()/1000)};
 await tx.update(sessions).set(livePatch(s,{generation:job.generation,deadline:job.deadline,phase:"scheduling"})).where(eq(sessions.id,id));return {s,job};}));
 let scheduleId:string,step="inventory";
 try{
  await assertProviderInventoryClear();
  step="absolute";scheduleId=await publishAccounted(claim.job);
  if(isSmoke(claim.s.configSnapshot)){step="smoke_stop";const early={...claim.job,tickAt:claim.job.deadline-15};if(early.tickAt<=Math.floor(Date.now()/1000))throw Error("Smoke setup elapsed");await publishAccounted(early);}
 }
 catch(error){console.warn("BALDBOSS_CONNECTION_PREFLIGHT_FAILED",JSON.stringify({sessionId:id,step,...schedulerPublishDiagnostic(error)}));await endControlledSession(id,"schedule_failed",owner);throw Error("Independent deadline unavailable");}
 const proceed=await withDatabase(db=>db.transaction(async tx=>{const {g,s,u}=await locked(tx,id,owner),p=state(s);if((g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==true||!p.success||p.data.generation!==claim.job.generation||p.data.phase!=="scheduling"||s.status!=="pending"||u.status!=="active"||!controlledReady(g.usagePolicy,u.clerkUserId,s.bossId)||!supervisedSnapshotAllowed(s.configSnapshot,g.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)||s.expiresAt.getTime()-Date.now()<(isSmoke(s.configSnapshot)?25000:15000))return false;
 await tx.update(sessions).set(livePatch(s,{...p.data,phase:"creating",scheduleId})).where(eq(sessions.id,id));return true;}));
 if(!proceed){await endControlledSession(id,"admission_cancelled",owner);throw Error("Connection cancelled");}
 const snapshot=z.object({boss:z.object({persona:z.string(),avatarRef:z.string().nullable(),voiceId:z.string().nullable(),research:z.object({enabled:z.boolean()})}),rubric:runtimeRubricSchema,meetingPolicy:meetingPolicySchema}).parse(claim.s.configSnapshot);
 let grant;
 try{const api=getNapsterReadClient();const agent=await api.getAgent(getPinnedAgentId(claim.s.configSnapshot));if(agent.providerSettings?.instructions!==snapshot.boss.persona||agent.companionId!==snapshot.boss.avatarRef||agent.voiceId!==snapshot.boss.voiceId||agent.useWebSearch!==snapshot.boss.research.enabled||agent.disableIdleTimeout!==false||agent.mode!=="conversation")throw Error("Provider drift");
 // The provider receives only meeting context, never private account identifiers. Memory key intentionally omitted.
 grant=await api.createConnection(agent.id,id,{rubric:snapshot.rubric,meetingPolicy:snapshot.meetingPolicy,proposalBrief:claim.s.initialBrief??"",instruction:isSmoke(claim.s.configSnapshot)?"Supervised smoke test only: introduce yourself, respond to the user, call get_session_state and get_evaluation_rubric, do not start an assessment or request an extension.":"Use the supplied rubric; never invent scores or evidence. Await application-confirmed stage transitions."});
 }catch{await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner),p=state(s);if(p.success&&p.data.generation===claim.job.generation&&!s.reconciledAt)await tx.update(sessions).set({...livePatch(s,{...p.data,phase:"unknown"}),status:"ending",terminationReason:"provider_creation_unresolved"}).where(eq(sessions.id,id));}));throw Error("Provider connection unresolved; no retry permitted");}
 const deliver=await withDatabase(db=>db.transaction(async tx=>{const {g,s,u}=await locked(tx,id,owner),p=state(s);if(!p.success||p.data.generation!==claim.job.generation||s.reconciledAt||s.providerConnectionId&&s.providerConnectionId!==grant.connection.id)throw Error("Provider binding conflict");
 const allowed=controlledReady(g.usagePolicy,u.clerkUserId,s.bossId)&&supervisedSnapshotAllowed(s.configSnapshot,g.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)&&s.status==="pending"&&u.status==="active"&&s.expiresAt.getTime()>Date.now()+5000;
 await tx.update(sessions).set({...livePatch(s,{...p.data,phase:"bound"}),providerConnectionId:grant.connection.id,providerSessionId:grant.connection.id,status:allowed?"pending":"ending"}).where(eq(sessions.id,id));return allowed;}));
 if(!deliver){await endControlledSession(id,"connection_cancelled",owner);throw Error("Connection deadline elapsed");}return grant;
}
export async function confirmControlledReady(owner:string,id:string,connectionId?:string){
 const prior=await withDatabase(db=>db.transaction(async tx=>{const {s,u,g}=await locked(tx,id,owner);if(!controlledReady(g.usagePolicy,u.clerkUserId,s.bossId)||!supervisedSnapshotAllowed(s.configSnapshot,g.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)||u.status!=="active"||!s.providerConnectionId||(connectionId!==undefined&&s.providerConnectionId!==connectionId)||!["pending","active"].includes(s.status)||s.expiresAt<=new Date())throw Error("Connection unavailable");return s;}));
 if(prior.status==="active")return;
 const api=getNapsterReadClient();let p=await api.getSession(prior.providerConnectionId!);
 for(let i=0;i<3&&p.status==="pending";i++){await new Promise(r=>setTimeout(r,500*(i+1)));p=await api.getSession(prior.providerConnectionId!);}
 if(p.status!=="started"||p.tags?.baldbossSession!==id){console.warn("BALDBOSS_PROVIDER_READY_REJECTED",JSON.stringify({sessionId:id,providerStatus:p.status,tagMatches:p.tags?.baldbossSession===id,tagPresent:p.tags?.baldbossSession!==undefined}));throw Error("Provider readiness unconfirmed");}
 const job=await withDatabase(db=>db.transaction(async tx=>{const {s,u,g}=await locked(tx,id,owner);if(!controlledReady(g.usagePolicy,u.clerkUserId,s.bossId)||!supervisedSnapshotAllowed(s.configSnapshot,g.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)||u.status!=="active"||!["pending","active"].includes(s.status)||s.providerConnectionId!==p.id||s.expiresAt<=new Date())throw Error("Connection unavailable");if(s.status==="active")return null;const policy=meetingPolicySchema.parse((s.configSnapshot as {meetingPolicy:unknown}).meetingPolicy);const stageDeadlineAt=isSmoke(s.configSnapshot)?new Date(s.expiresAt.getTime()-15000):new Date(Math.min(s.expiresAt.getTime()-reservationPolicy.parse((s.configSnapshot as {reservationPolicy:unknown}).reservationPolicy).finalizationReserveSeconds*1000,Date.now()+policy.pitchSeconds*1000));const job=stageBoundaryJob({...s,status:"active",stageDeadlineAt});await tx.update(sessions).set({status:"active",startedAt:typeof p.startedAt==="number"&&p.startedAt>0?new Date(p.startedAt*1000):new Date(),stageDeadlineAt,contextState:{...s.contextState as object,readyConfirmedAt:new Date().toISOString()},rowVersion:s.rowVersion+1}).where(eq(sessions.id,id));return job;}));
 if(job&&!isSmoke(prior.configSnapshot)){try{await publishAccounted(job);}catch{await endControlledSession(id,"stage_schedule_failed",owner);throw Error("Stage scheduler unavailable");}}
}
export async function assertProviderInventoryClear(exceptClosedId?:string){const api=getNapsterReadClient();return verifyClearProviderInventory(page=>api.listSessions(page),exceptClosedId);}
async function findOrphan(id:string){const api=getNapsterReadClient(),matches:string[]=[];for(let page=0;page<20;page++){const result=await api.listSessions(page);for(const p of result.items)if(p.tags?.baldbossSession===id)matches.push(p.id);if(result.items.length<100){if(matches.length!==1)throw Error("Orphan identity unresolved");return matches[0];}}throw Error("Provider inventory incomplete");}
export async function endControlledSession(id:string,reason:string,owner?:string,job?:DeadlineJob){
 z.uuid().parse(id);if(job){deadlineJob.parse(job);if(job.tickAt!==undefined)throw Error("Not an absolute deadline job");}
 const claim=await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner);if(s.reconciledAt)return null;const p=state(s);
 if(job&&(!p.success||p.data.generation!==job.generation||p.data.deadline!==job.deadline))return null;
 if(job&&Date.now()<job.deadline*1000)throw Error("Deadline not reached");
 if(p.success&&(p.data.leaseUntil??0)>Date.now())throw Error("Termination already in progress");
 const live=p.success?{...p.data,leaseUntil:Date.now()+90000}:undefined;
 await tx.update(sessions).set({...(live?livePatch(s,live):{rowVersion:s.rowVersion+1}),status:"ending",processingState:"finalizing",terminationReason:reason}).where(eq(sessions.id,id));
 return {s,p};}));
 if(!claim)return {resolved:true};let connection=claim.s.providerConnectionId;
 try{
 if(!connection&&(!claim.p.success||claim.p.data.phase==="scheduling")){await settle(id,null,0,0n,null);return {resolved:true};}
 if(!connection){connection=await findOrphan(id);const recovered=connection;await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id);if(s.providerConnectionId&&s.providerConnectionId!==recovered||s.reconciledAt)throw Error("Orphan binding conflict");await tx.update(sessions).set({providerConnectionId:recovered,providerSessionId:recovered}).where(eq(sessions.id,id));}));}
 const observed=await getNapsterReadClient().terminateAndInspect(connection);
 console.info("BALDBOSS_PROVIDER_CLOSURE_OBSERVED",JSON.stringify({sessionId:id,status:observed.status,tagMatches:observed.tags?.baldbossSession===id,tagPresent:observed.tags?.baldbossSession!==undefined,hasCost:typeof observed.cost==="number",hasStartedAt:!!observed.startedAt,hasClosedAt:!!observed.closedAt}));
 const evidence=verifiedSettlement(observed,connection,id);if(!evidence)throw Error("Provider closure or duration unresolved");
 if((claim.s.configSnapshot as {supervisedMode?:unknown}).supervisedMode)await assertProviderInventoryClear(connection);
 const p=reservationPolicy.parse((claim.s.configSnapshot as {reservationPolicy:unknown}).reservationPolicy);
 const seconds=evidence.startedAt!==null?Math.ceil((evidence.closedAt-evidence.startedAt)/p.billingGranularitySeconds)*p.billingGranularitySeconds:0,cost=BigInt(Math.ceil(evidence.cost*1000000));
 // Preserve a partial report without blocking settlement if the evaluation was interrupted.
 try{await finalizeReport(claim.s.userId,id);}catch{/* report remains unavailable */}
 await settle(id,connection,seconds,cost,new Date(evidence.closedAt*1000),observed);
 // The financial transaction has committed. Import already verified detail history in a separate transaction; no new provider read here.
 if(observed.conversation)try{await recoverClosedHistory(claim.s.userId,id,observed);}catch{console.warn("BALDBOSS_HISTORY_RECOVERY_DEFERRED",{sessionId:id});}
 return {resolved:true};
 }catch(error){
 console.warn("BALDBOSS_CLOSURE_UNRESOLVED",JSON.stringify({sessionId:id,kind:error instanceof NapsterError?error.kind:"binding_or_settlement",httpStatus:error instanceof NapsterError?error.status:undefined,validationFields:error instanceof NapsterError?error.validationFields:undefined}));
 await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id),p=state(s);const observed=error instanceof NapsterError?error.closedObservation:undefined;const closure=observed&&observed.id===s.providerConnectionId&&observed.sessionTag===id?new Date(observed.closedAt*1000):null;if(p.success&&!s.reconciledAt)await tx.update(sessions).set({...livePatch(s,{...p.data,leaseUntil:0}),...(closure?{providerClosedAt:closure}:{})}).where(eq(sessions.id,id));}));
 throw Error("Provider closure unresolved; reservation retained");
 }
}
export async function stopAllControlled(){const rows=await withDatabase(db=>db.select({id:sessions.id}).from(sessions).where(and(eq(sessions.budgetPool,"reserve"),inArray(sessions.status,[...unfinishedStatuses]))));let resolved=0;for(const row of rows){try{if((await endControlledSession(row.id,"kill_switch")).resolved)resolved++;}catch{/* retain reservation */}}return {total:rows.length,resolved};}

export async function recoverClosedHistory(owner:string,id:string,verifiedDetail?:z.infer<typeof sessionSchema>){
 z.uuid().parse(owner);z.uuid().parse(id);
 const prior=await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner);if(!s.reconciledAt||!s.providerClosedAt||s.status!=="completed"||!s.providerConnectionId)throw Error("Settled session required");return s;}));
 const connection=prior.providerConnectionId!;
 const api=getNapsterReadClient(),observed=verifiedDetail??await api.getSession(connection),evidence=verifiedSettlement(observed,connection,id);
 if(!evidence||evidence.startedAt===null||!prior.providerClosedAt||prior.providerClosedAt.getTime()!==Math.round(evidence.closedAt*1000)||prior.chargedCostMicrousd!==BigInt(Math.ceil(evidence.cost*1000000)))throw Error("Closed history binding mismatch");
 let history;
 try{history=verifiedDetail?.conversation?{items:verifiedDetail.conversation.items,unsupported:0,invalidMessages:0,toolEvents:0}:await api.getSessionHistory(connection);}catch{
  if(!observed.conversation)throw Error("Provider history unavailable");
  history={items:observed.conversation.items,unsupported:0,invalidMessages:0,toolEvents:0};
 }
 if(history.invalidMessages)throw Error("Provider message shape unresolved");
 return withDatabase(db=>db.transaction(async tx=>{
  const {s}=await locked(tx,id,owner);
  if(s.providerConnectionId!==connection||!s.reconciledAt||s.reconciledAt.getTime()!==prior.reconciledAt!.getTime()||s.chargedCostMicrousd!==prior.chargedCostMicrousd)throw Error("Closed history binding changed");
  const oldStatus=(s.contextState as {historyStatus?:string}).historyStatus;
  if(oldStatus==="reconciled"||oldStatus==="partial_stage_attribution"||oldStatus==="partial_history"||oldStatus==="empty_history")return {status:oldStatus,imported:0,alreadyImported:true};
  const transitions=await tx.select().from(sessionEvents).where(and(eq(sessionEvents.sessionId,id),eq(sessionEvents.eventType,"stage_entered")));
  // An old provider startedAt does not prove the app was active. Only actual app stage evidence can attribute.
  const confirmed=(s.contextState as {readyConfirmedAt?:unknown}).readyConfirmedAt;
  const boundaries=[...(typeof confirmed==="string"&&Number.isFinite(Date.parse(confirmed))?[{stage:"pitch" as const,at:new Date(confirmed)}]:[]),...transitions.flatMap(e=>e.stage?[{stage:e.stage,at:e.occurredAt}]:[])];
  const rows=planFinalHistory(connection,history.items,evidence.startedAt!,evidence.closedAt,boundaries);
  const priorMessages=await tx.select({id:sessionMessages.providerEventId}).from(sessionMessages).where(eq(sessionMessages.sessionId,id));
  const priorEvents=await tx.select({id:sessionEvents.providerEventId}).from(sessionEvents).where(and(eq(sessionEvents.sessionId,id),eq(sessionEvents.eventType,"provider_history_unattributed")));
  if(priorMessages.some(x=>!x.id?.startsWith("history:"))||priorMessages.length||priorEvents.length)throw Error("Existing final history requires manual comparison");
  let next=s.nextTimelineSequence;
  for(const row of rows){
   if(row.stage)await tx.insert(sessionMessages).values({sessionId:id,sequence:next++,speaker:row.speaker,stage:row.stage,content:row.text,startedAt:row.at,providerEventId:row.id,providerOrderKey:row.providerItemId??String(row.index),interrupted:row.interrupted,lateArrival:true});
   else await tx.insert(sessionEvents).values({sessionId:id,sequence:next++,eventType:"provider_history_unattributed",stage:null,providerEventId:row.id,idempotencyKey:row.id,payload:{speaker:row.speaker,text:row.text,historyIndex:row.index,providerItemId:row.providerItemId??null,interrupted:row.interrupted},occurredAt:row.at});
  }
  const historyStatus=history.unsupported?"partial_history":rows.length===0?"empty_history":rows.some(r=>r.stage===null)?"partial_stage_attribution":"reconciled";
  await tx.update(sessions).set({nextTimelineSequence:next,contextState:{...s.contextState as object,historyStatus},rowVersion:s.rowVersion+1,updatedAt:new Date()}).where(eq(sessions.id,id));
  await tx.insert(auditLogs).values({actorType:"system",action:"provider-history-recovered",resourceType:"session",resourceId:id,redactedChanges:{providerConnectionId:connection,historyStatus,imported:rows.length,unattributed:rows.filter(r=>!r.stage).length},outcome:"success"});
  return {status:historyStatus,imported:rows.length,alreadyImported:false};
 }));
}
