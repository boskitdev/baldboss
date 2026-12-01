import {pitchCaptureAllowance,pinnedSpeechGrace,protectedSpeechDeadline} from "./duration-policy";
import "server-only";
import {randomUUID} from "node:crypto";
import {and,eq,inArray} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {appConfig,sessions,users,usageLedger,sessionMessages,sessionEvents,auditLogs,proposalRevisions} from "@/integrations/database/schema";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
import {verifyClearProviderInventory} from "@/integrations/napster/inventory";
import {planFinalHistory} from "./final-history";
import {recoverPitch,pitchRecoveryBounds} from "./pitch-recovery";
import {proposalTitleExcerpt} from "./title-policy";
import {NapsterError} from "@/integrations/napster/rest-core";
import {verifiedSettlement,sessionSchema} from "@/integrations/napster/contracts";
import {deadlineJob,stageBoundaryJob,schedulerPublishDiagnostic,type DeadlineJob} from "@/integrations/scheduler/qstash";
import {publishAccounted} from "@/integrations/scheduler/accounting.server";
import {schedulerLedger,closeScheduler} from "@/integrations/scheduler/accounting";
import {getPinnedAgentId} from "@/modules/bosses/configuration";
import {meetingPolicySchema} from "@/config/policies";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
import {finalizeReport} from "@/modules/reports/report.server";
import {isSmoke} from "./controlled-policy";
import {executionAllowed,isLiveNapster} from "./public-execution";
import {pinnedStagePlan} from "@/config/stage-plan";
import {composeMeetingProfile} from "./meeting-instructions";
import {clockPolicy,meetingTiming,activateClock,endClock,userCharge,setupLimit,pendingAdmissionAt,beginTechnicalSetup} from "./meeting-clock";
import {reservationPolicy,unfinishedStatuses} from "./admission";
type Session=typeof sessions.$inferSelect;
function canonical(v:unknown):unknown{return Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;}
const sameSettings=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];
const liveSchema=z.object({generation:z.uuid(),deadline:z.number().int().positive(),phase:z.enum(["waiting","scheduling","creating","bound","unknown"]),scheduleId:z.string().optional(),leaseUntil:z.number().optional()});
function state(s:Session){return liveSchema.safeParse((s.contextState as {live?:unknown}).live);}
function livePatch(s:Session,live:z.infer<typeof liveSchema>){return {contextState:{...s.contextState as object,live},updatedAt:new Date(),rowVersion:s.rowVersion+1};}
function napster(s:Session){return isLiveNapster(s);}
async function locked(tx:Tx,id:string,owner?:string){const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");const [base]=await tx.select({userId:sessions.userId}).from(sessions).where(eq(sessions.id,id));if(!g||!base||owner&&owner!==base.userId)throw Error("Session unavailable");const [u]=await tx.select().from(users).where(eq(users.id,base.userId)).for("update");const [s]=await tx.select().from(sessions).where(eq(sessions.id,id)).for("update");if(!u||!s||!napster(s))throw Error("Session unavailable");return {g,u,s};}
async function settle(id:string,connectionId:string|null,actualSeconds:number,cost:bigint,closedAt:Date|null,observed?:z.infer<typeof sessionSchema>){
 return withDatabase(db=>db.transaction(async tx=>{const {g,u,s}=await locked(tx,id);if(s.reconciledAt)return;if(s.status!=="ending"||s.providerConnectionId!==connectionId)throw Error("Settlement binding changed");
 if(connectionId&&!closedAt||!connectionId&&(actualSeconds||cost!==0n)||!Number.isSafeInteger(actualSeconds)||actualSeconds<0||cost<0n||u.reservedSeconds<s.reservedSeconds||(s.budgetPool==="reserve"?g.reserveReservedMicrousd:g.publicReservedMicrousd)<s.reservedCostMicrousd)throw Error("Settlement unresolved");
 const historyStatus=observed?.historyIssue??"not_available";
 const clock=clockPolicy(s.configSnapshot),timing=meetingTiming(s.contextState);
 if(clock&&!timing&&(!pendingAdmissionAt(s.contextState)||connectionId||actualSeconds||cost!==0n))throw Error("Missing durable meeting timing");
 const userSeconds=clock?(timing?userCharge(timing,closedAt):0):actualSeconds;
 const finalTiming=clock&&timing?{...endClock(timing,closedAt??new Date()),providerBillableSeconds:actualSeconds}:undefined;
 if(userSeconds||cost)await tx.insert(usageLedger).values({userId:u.id,sessionId:id,entryType:"charge",chargedDeltaSeconds:userSeconds,chargedDeltaMicrousd:cost,budgetPool:s.budgetPool,idempotencyKey:"charge:"+id,reasonCode:"provider_finalized",reason:"Finalized meeting usage and actual provider cost",providerReference:connectionId,metadata:finalTiming?{providerBillableSeconds:actualSeconds,activeStartAt:finalTiming.activeStartAt??null,userEndAt:finalTiming.userEndAt??null}:{}});
 if(s.reservedSeconds||s.reservedCostMicrousd)await tx.insert(usageLedger).values({userId:u.id,sessionId:id,entryType:"release",reservedDeltaSeconds:-s.reservedSeconds,reservedDeltaMicrousd:-s.reservedCostMicrousd,budgetPool:s.budgetPool,idempotencyKey:"release:"+id,reasonCode:"provider_finalized",reason:"Release resolved reservation"});
 await tx.update(users).set({reservedSeconds:u.reservedSeconds-s.reservedSeconds,chargedSeconds:u.chargedSeconds+userSeconds,updatedAt:new Date()}).where(eq(users.id,u.id));
 let usagePolicy=g.usagePolicy;try{usagePolicy={...g.usagePolicy as object,schedulerAccounting:closeScheduler(schedulerLedger(g.usagePolicy),id)};}catch{console.warn("BALDBOSS_SCHEDULER_SETTLEMENT_DEFERRED",{sessionId:id});}
 await tx.update(appConfig).set({usagePolicy,...(s.budgetPool==="reserve"?{reserveReservedMicrousd:g.reserveReservedMicrousd-s.reservedCostMicrousd,reserveChargedMicrousd:g.reserveChargedMicrousd+cost}:{publicReservedMicrousd:g.publicReservedMicrousd-s.reservedCostMicrousd,publicChargedMicrousd:g.publicChargedMicrousd+cost}),updatedAt:new Date()}).where(eq(appConfig.id,"global"));
 await tx.update(sessions).set({status:connectionId?"completed":"cancelled",processingState:"finalizing",contextState:{...s.contextState as object,...((clock||(s.contextState as {readyConfirmedAt?:string}).readyConfirmedAt)?{}:s.startedAt?{readyConfirmedAt:s.startedAt.toISOString()}:{}),historyStatus,...(finalTiming?{meetingTiming:finalTiming}:{})},reservedSeconds:0,reservedCostMicrousd:0n,consumedSeconds:userSeconds,chargedCostMicrousd:cost,providerClosedAt:closedAt,startedAt:observed?.startedAt&&observed.startedAt>0?new Date(observed.startedAt*1000):s.startedAt,reconciledAt:new Date(),endedAt:closedAt??new Date(),rowVersion:s.rowVersion+1}).where(eq(sessions.id,id));
 }));
}
// Protect abandonment separately. Its generation is invalidated atomically when Connect is accepted.
export async function protectPendingAdmission(owner:string,id:string){
 const claim=await withDatabase(db=>db.transaction(async tx=>{const {g,u,s}=await locked(tx,id,owner),existing=state(s),pending=pendingAdmissionAt(s.contextState);
 if(s.reconciledAt||s.status!=="pending"||s.providerConnectionId||!pending||meetingTiming(s.contextState)||pending.getTime()<=Date.now()||!executionAllowed(g,u,s)||u.status!=="active")throw Error("Pending admission unavailable");
 if(existing.success){if(existing.data.phase==="waiting"&&existing.data.scheduleId)return null;throw Error("Admission protection already in progress");}
 const job={sessionId:id,generation:randomUUID(),deadline:Math.ceil(pending.getTime()/1000)};
 await tx.update(sessions).set(livePatch(s,{generation:job.generation,deadline:job.deadline,phase:"waiting"})).where(eq(sessions.id,id));return job;}));
 if(!claim)return;
 let scheduleId:string;try{scheduleId=await publishAccounted(claim);}catch{await endControlledSession(id,"schedule_failed",owner);throw Error("Pending admission protection unavailable");}
 await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner),p=state(s);if(!p.success||p.data.phase!=="waiting"||p.data.generation!==claim.generation||s.status!=="pending"||s.reconciledAt)throw Error("Pending admission unavailable");await tx.update(sessions).set(livePatch(s,{...p.data,scheduleId})).where(eq(sessions.id,id));}));
}
export async function prepareControlledConnection(owner:string,id:string){
 const claim=await withDatabase(db=>db.transaction(async tx=>{const {g,u,s}=await locked(tx,id,owner),existing=state(s),now=new Date();
 if(!executionAllowed(g,u,s)||u.status!=="active"||s.status!=="pending"||s.providerConnectionId||s.reconciledAt)throw Error("Connection already attempted or unavailable");
 if(existing.success&&existing.data.phase==="scheduling"&&existing.data.scheduleId&&setupLimit(s)>now)return null;
 const clock=clockPolicy(s.configSnapshot),pending=pendingAdmissionAt(s.contextState);
 if(clock&&pending&&!meetingTiming(s.contextState)){
  if(!existing.success||existing.data.phase!=="waiting"||!existing.data.scheduleId)throw Error("Pending admission not protected");
  const setup=beginTechnicalSetup(s.contextState,clock,now),job={sessionId:id,generation:randomUUID(),deadline:Math.floor(setup.expiresAt.getTime()/1000)};
  const next={...s,expiresAt:setup.expiresAt,contextState:{...s.contextState as object,meetingTiming:setup.timing,pendingGuard:{generation:existing.data.generation,deadline:existing.data.deadline}}};
  await tx.update(sessions).set({...livePatch(next,{generation:job.generation,deadline:job.deadline,phase:"scheduling"}),expiresAt:setup.expiresAt}).where(eq(sessions.id,id));
  return {s:next,job};
 }
 // Legacy fixtures and already admitted pre-upgrade records retain their original clock.
 if(existing.success||setupLimit(s).getTime()-now.getTime()<10000)throw Error("Connection already attempted or unavailable");
 const job={sessionId:id,generation:randomUUID(),deadline:Math.floor(s.expiresAt.getTime()/1000)};
 await tx.update(sessions).set(livePatch(s,{generation:job.generation,deadline:job.deadline,phase:"scheduling"})).where(eq(sessions.id,id));return {s,job};}));
 if(!claim)return;
 let scheduleId:string,step="absolute";
 try{
  step="absolute";scheduleId=await publishAccounted(claim.job);
  if(clockPolicy(claim.s.configSnapshot)){step="setup_stop";const setup={...claim.job,tickAt:Math.ceil(setupLimit(claim.s).getTime()/1000)};if(setup.tickAt<=Math.floor(Date.now()/1000))throw Error("Setup elapsed");await publishAccounted(setup);}
  else if(isSmoke(claim.s.configSnapshot)){step="smoke_stop";const early={...claim.job,tickAt:claim.job.deadline-15};if(early.tickAt<=Math.floor(Date.now()/1000))throw Error("Smoke setup elapsed");await publishAccounted(early);}
 }
 catch(error){console.warn("BALDBOSS_CONNECTION_PREFLIGHT_FAILED",JSON.stringify({sessionId:id,step,...schedulerPublishDiagnostic(error)}));await endControlledSession(id,"schedule_failed",owner);throw Error("Independent deadline unavailable");}
 await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner),p=state(s);if(!p.success||p.data.generation!==claim.job.generation||s.status!=="pending"||p.data.phase!=="scheduling")throw Error("Setup unavailable");await tx.update(sessions).set(livePatch(s,{...p.data,scheduleId})).where(eq(sessions.id,id));}));
}
export async function issueControlledConnection(owner:string,id:string){
 let claim=await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner),p=state(s);return p.success&&p.data.phase==="scheduling"&&p.data.scheduleId&&s.status==="pending"?{s,job:{sessionId:id,generation:p.data.generation,deadline:p.data.deadline},scheduleId:p.data.scheduleId}:null;}));
 if(!claim){await prepareControlledConnection(owner,id);claim=await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner),p=state(s);if(!p.success||p.data.phase!=="scheduling"||!p.data.scheduleId||s.status!=="pending")throw Error("Setup unavailable");return {s,job:{sessionId:id,generation:p.data.generation,deadline:p.data.deadline},scheduleId:p.data.scheduleId};}));}
 const prepared=claim,scheduleId=prepared.scheduleId;
 const inventoryStart=Date.now();
 try{await assertProviderInventoryClear();}catch{throw Error("Provider inventory unresolved; protected setup will close");}
 console.info("BALDBOSS_STARTUP_TIMING",JSON.stringify({sessionId:id,step:"provider_inventory",ms:Date.now()-inventoryStart}));
 const snapshot=z.object({boss:z.object({persona:z.string(),avatarRef:z.string().nullable(),voiceId:z.string().nullable(),research:z.object({enabled:z.boolean(),providerLanguage:z.string().optional(),providerTurnDetection:z.unknown().optional(),providerNoiseReduction:z.unknown().optional()})}),rubric:runtimeRubricSchema,meetingPolicy:meetingPolicySchema}).parse(prepared.s.configSnapshot);
 let agent:Awaited<ReturnType<ReturnType<typeof getNapsterReadClient>["getAgent"]>>;
 const api=getNapsterReadClient();
 try{const verifyStart=Date.now();agent=await api.getAgent(getPinnedAgentId(prepared.s.configSnapshot));if(agent.providerSettings?.instructions!==snapshot.boss.persona||agent.companionId!==snapshot.boss.avatarRef||agent.voiceId!==snapshot.boss.voiceId||agent.useWebSearch!==snapshot.boss.research.enabled||agent.disableIdleTimeout!==false||agent.mode!=="conversation"||snapshot.boss.research.providerLanguage&&agent.language!==snapshot.boss.research.providerLanguage||snapshot.boss.research.providerTurnDetection&&!sameSettings(agent.providerSettings?.turnDetection,snapshot.boss.research.providerTurnDetection)||snapshot.boss.research.providerNoiseReduction&&!sameSettings(agent.providerSettings?.noiseReduction,snapshot.boss.research.providerNoiseReduction))throw Error("Provider drift");
 console.info("BALDBOSS_STARTUP_TIMING",JSON.stringify({sessionId:id,step:"provider_config_readback",ms:Date.now()-verifyStart}));
 }catch{throw Error("Provider preflight failed; protected setup will close");}
 const proceed=await withDatabase(db=>db.transaction(async tx=>{const {g,s,u}=await locked(tx,id,owner),p=state(s);if(!p.success||p.data.generation!==prepared.job.generation||p.data.phase!=="scheduling"||s.status!=="pending"||u.status!=="active"||!executionAllowed(g,u,s)||setupLimit(s).getTime()-Date.now()<(clockPolicy(s.configSnapshot)?10000:isSmoke(s.configSnapshot)?25000:15000))return false;
 await tx.update(sessions).set(livePatch(s,{...p.data,phase:"creating",scheduleId})).where(eq(sessions.id,id));return true;}));
 if(!proceed)throw Error("Connection already attempted or unavailable");
 let grant;
 try{const createStart=Date.now();
 // The provider receives only meeting context, never private account identifiers. Memory key intentionally omitted.
 grant=await api.createConnection(agent.id,id,composeMeetingProfile(snapshot.rubric,snapshot.meetingPolicy,prepared.s.initialBrief??"",{integration:isSmoke(prepared.s.configSnapshot),research:snapshot.boss.research.enabled,language:snapshot.boss.research.providerLanguage,persona:snapshot.boss.persona,stagePlan:pinnedStagePlan(prepared.s.configSnapshot)}));
 console.info("BALDBOSS_STARTUP_TIMING",JSON.stringify({sessionId:id,step:"provider_create",ms:Date.now()-createStart}));
 }catch{await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner),p=state(s);if(p.success&&p.data.generation===prepared.job.generation&&!s.reconciledAt)await tx.update(sessions).set({...livePatch(s,{...p.data,phase:"unknown"}),status:"ending",terminationReason:"provider_creation_unresolved"}).where(eq(sessions.id,id));}));throw Error("Provider connection unresolved; no retry permitted");}
 const deliver=await withDatabase(db=>db.transaction(async tx=>{const {g,s,u}=await locked(tx,id,owner),p=state(s);if(!p.success||p.data.generation!==prepared.job.generation||s.reconciledAt||s.providerConnectionId&&s.providerConnectionId!==grant.connection.id)throw Error("Provider binding conflict");
 const allowed=executionAllowed(g,u,s)&&s.status==="pending"&&u.status==="active"&&setupLimit(s).getTime()>Date.now()+5000;
 await tx.update(sessions).set({...livePatch(s,{...p.data,phase:"bound"}),providerConnectionId:grant.connection.id,providerSessionId:grant.connection.id,status:allowed?"pending":"ending"}).where(eq(sessions.id,id));return allowed;}));
 if(!deliver){await endControlledSession(id,"connection_cancelled",owner);throw Error("Connection deadline elapsed");}return {...grant,setupDeadline:setupLimit(prepared.s).toISOString()};
}
export async function confirmControlledReady(owner:string,id:string,connectionId?:string,openingObserved?:"completed"|"superseded"|"integration"){
 const prior=await withDatabase(db=>db.transaction(async tx=>{const {s,u,g}=await locked(tx,id,owner);if(!executionAllowed(g,u,s)||u.status!=="active"||!s.providerConnectionId||(connectionId!==undefined&&s.providerConnectionId!==connectionId)||!["pending","active"].includes(s.status)||s.expiresAt<=new Date())throw Error("Connection unavailable");return s;}));
 if(prior.status==="active"){if(clockPolicy(prior.configSnapshot)&&!(prior.contextState as {activeProtection?:boolean}).activeProtection)throw Error("Active protection pending");return;}
 const api=getNapsterReadClient();let p=await api.getSession(prior.providerConnectionId!);
 for(let i=0;i<3&&p.status==="pending";i++){await new Promise(r=>setTimeout(r,500*(i+1)));p=await api.getSession(prior.providerConnectionId!);}
 if(p.status!=="started"||p.tags?.baldbossSession!==id){console.warn("BALDBOSS_PROVIDER_READY_REJECTED",JSON.stringify({sessionId:id,providerStatus:p.status,tagMatches:p.tags?.baldbossSession===id,tagPresent:p.tags?.baldbossSession!==undefined}));throw Error("Provider readiness unconfirmed");}
 const clock=clockPolicy(prior.configSnapshot);
 if(clock){
  const prepared=await withDatabase(db=>db.transaction(async tx=>{const {s,u,g}=await locked(tx,id,owner),live=state(s),timing=meetingTiming(s.contextState);
   if(!executionAllowed(g,u,s)||u.status!=="active"||s.providerConnectionId!==p.id||!live.success||!live.data.scheduleId||!timing)throw Error("Connection unavailable");
   if(s.status==="active"&&(s.contextState as {activeProtection?:boolean}).activeProtection)return null;
   if(s.status!=="pending"||(s.contextState as {readyClaim?:unknown}).readyClaim)throw Error("Readiness already being established");
   const proposed=activateClock(timing,clock,new Date(),s.expiresAt);
   const deadline=Date.parse(proposed.activeDeadlineAt!);
   const stop={sessionId:id,generation:live.data.generation,deadline:live.data.deadline,tickAt:Math.ceil(deadline/1000)};
   const policy=meetingPolicySchema.parse((s.configSnapshot as {meetingPolicy:unknown}).meetingPolicy),reserve=reservationPolicy.parse((s.configSnapshot as {reservationPolicy:unknown}).reservationPolicy).finalizationReserveSeconds*1000;
   const grace=pinnedSpeechGrace(s.configSnapshot),mandatory=reserve/1000+pitchCaptureAllowance(policy)+policy.improvementSeconds+policy.verdictSeconds+2*policy.assessmentHardTimeoutSeconds+(policy.endingPolicy?.enabled?policy.endingPolicy.decisionSeconds:0)+2*grace;
   const turnGrace=(s.configSnapshot as {timingTrial?:string}).timingTrial==="bounded-turn-v2"?30:grace;
   const stageDeadlineAt=isSmoke(s.configSnapshot)?new Date(deadline):new Date(turnGrace?protectedSpeechDeadline(Date.parse(proposed.activeStartAt!),policy.pitchSeconds,turnGrace,deadline,mandatory):Math.min(deadline-reserve,Date.parse(proposed.activeStartAt!)+policy.pitchSeconds*1000));
   const ctx={...s.contextState as object,readyClaim:proposed.activeStartAt,readyStageDeadlineAt:stageDeadlineAt.toISOString(),stageTargetAt:new Date(Math.min(stageDeadlineAt.getTime(),Date.parse(proposed.activeStartAt!)+policy.pitchSeconds*1000)).toISOString()};
   const stage=stageBoundaryJob({...s,status:"active",stageDeadlineAt,contextState:{...ctx,meetingTiming:proposed}});
   await tx.update(sessions).set({contextState:ctx,rowVersion:s.rowVersion+1}).where(eq(sessions.id,id));
   return {stop,claim:proposed.activeStartAt!,deadline,stage,stageDeadlineAt};
  }));
  if(!prepared)return;
  try{
   const scheduleStart=Date.now();await publishAccounted(prepared.stop);
   if(prepared.stage&&prepared.stage.tickAt!==prepared.stop.tickAt)await publishAccounted(prepared.stage);
   await withDatabase(db=>db.transaction(async tx=>{const {s,u,g}=await locked(tx,id,owner),t=meetingTiming(s.contextState),now=new Date();
    if(!t||s.status!=="pending"||(s.contextState as {readyClaim?:unknown}).readyClaim!==prepared.claim||s.providerConnectionId!==p.id||!executionAllowed(g,u,s)||u.status!=="active"||now>=new Date(t.setupDeadlineAt)||prepared.deadline-now.getTime()<1000||prepared.stageDeadlineAt.getTime()-now.getTime()<1000)throw Error("Readiness expired");
    // Scheduling overhead is setup time. The prepublished stop is conservative by its measured acknowledgement latency.
    const active={...t,activeStartAt:now.toISOString(),activeDeadlineAt:new Date(prepared.deadline).toISOString()};
    const stageDeadlineAt=prepared.stageDeadlineAt;
    const contextState={...s.contextState as object,meetingTiming:active,readyConfirmedAt:now.toISOString(),activeProtection:true,...(openingObserved?{openingObservation:{source:"browser",outcome:openingObserved,completionEvidence:openingObserved==="completed"?"bounded_playback_inference":openingObserved,confirmedAt:now.toISOString()}}:{})};
    await tx.update(sessions).set({status:"active",startedAt:typeof p.startedAt==="number"&&p.startedAt>0?new Date(p.startedAt*1000):null,stageDeadlineAt,contextState,rowVersion:s.rowVersion+1}).where(eq(sessions.id,id));
    console.info("BALDBOSS_STARTUP_TIMING",JSON.stringify({sessionId:id,step:"ready",setupMs:now.getTime()-Date.parse(t.setupStartedAt??s.createdAt.toISOString()),activeScheduleMs:now.getTime()-scheduleStart,activeAllowanceMs:prepared.deadline-now.getTime()}));
       }));
  }catch(error){console.warn("BALDBOSS_READINESS_PROTECTION_FAILED",JSON.stringify({sessionId:id,...schedulerPublishDiagnostic(error),stateError:error instanceof Error&&["Stale stage boundary","Readiness expired","Scheduler reservation exhausted","Recovery capacity protected","Previous scheduler publish unresolved or terminal","Scheduler generation mismatch","Live execution not activated"].includes(error.message)?error.message:undefined}));await endControlledSession(id,"readiness_protection_failed",owner);throw Error("Independent active deadline unavailable");}
  return;
 }
 // Historical/fixture policy compatibility; never reinterpret settled records.
 const job=await withDatabase(db=>db.transaction(async tx=>{const {s,u,g}=await locked(tx,id,owner);if(!executionAllowed(g,u,s)||u.status!=="active"||!["pending","active"].includes(s.status)||s.providerConnectionId!==p.id||s.expiresAt<=new Date())throw Error("Connection unavailable");if(s.status==="active")return null;const policy=meetingPolicySchema.parse((s.configSnapshot as {meetingPolicy:unknown}).meetingPolicy);const stageDeadlineAt=isSmoke(s.configSnapshot)?new Date(s.expiresAt.getTime()-15000):new Date(Math.min(s.expiresAt.getTime()-reservationPolicy.parse((s.configSnapshot as {reservationPolicy:unknown}).reservationPolicy).finalizationReserveSeconds*1000,Date.now()+policy.pitchSeconds*1000));const job=stageBoundaryJob({...s,status:"active",stageDeadlineAt});await tx.update(sessions).set({status:"active",startedAt:typeof p.startedAt==="number"&&p.startedAt>0?new Date(p.startedAt*1000):new Date(),stageDeadlineAt,contextState:{...s.contextState as object,readyConfirmedAt:new Date().toISOString()},rowVersion:s.rowVersion+1}).where(eq(sessions.id,id));return job;}));
 if(job&&!isSmoke(prior.configSnapshot)){try{await publishAccounted(job);}catch{await endControlledSession(id,"stage_schedule_failed",owner);throw Error("Stage scheduler unavailable");}}

}
export async function assertProviderInventoryClear(exceptClosedId?:string){const api=getNapsterReadClient();return verifyClearProviderInventory(page=>api.listSessions(page),exceptClosedId);}
async function findOrphan(id:string){const api=getNapsterReadClient(),matches:string[]=[];for(let page=0;page<20;page++){const result=await api.listSessions(page);for(const p of result.items)if(p.tags?.baldbossSession===id)matches.push(p.id);if(result.items.length<100){if(matches.length!==1)throw Error("Orphan identity unresolved");return matches[0];}}throw Error("Provider inventory incomplete");}
// Bound read at existing stage transitions and foreground checks; no polling schedule.
export async function verifyLiveStageProvider(s:{id:string;userId:string;providerConnectionId:string|null}){
 if(!s.providerConnectionId)throw Error("Live provider binding missing");
 const observed=await getNapsterReadClient().getSession(s.providerConnectionId);
 if(observed.id!==s.providerConnectionId||observed.tags?.baldbossSession!==s.id)throw Error("Provider binding unverified");
 if(observed.status==="closed"||observed.status==="failed"){
  console.info("BALDBOSS_STAGE_PROVIDER_CLOSED",JSON.stringify({sessionId:s.id,status:observed.status,closedAt:observed.closedAt??null,closeReason:observed.closeReason?.match(/^[a-zA-Z0-9_-]{1,80}$/)?.[0]??null}));
  await endControlledSession(s.id,"provider_closed",s.userId);return false;
 }
 if(observed.status!=="started")throw Error("Provider liveness unverified");
 return true;
}
export async function endControlledSession(id:string,reason:string,owner?:string,job?:DeadlineJob,stageGuard?:DeadlineJob){
 z.uuid().parse(id);if(job){deadlineJob.parse(job);if(job.tickAt!==undefined)throw Error("Not an absolute deadline job");}
 const claim=await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner);if(s.reconciledAt)return null;const p=state(s);if(stageGuard&&(s.status!=="active"||!p.success||p.data.generation!==stageGuard.generation||p.data.deadline!==stageGuard.deadline||stageBoundaryJob(s)?.tickAt!==stageGuard.tickAt))return null;
  // A setup callback may have read pending just before readiness committed. Recheck under the same session lock.
  if(reason==="setup_deadline"&&s.status==="active"&&(s.contextState as {activeProtection?:boolean}).activeProtection)return null;
 if(job&&(!p.success||p.data.generation!==job.generation||p.data.deadline!==job.deadline)){
 const prior=(s.contextState as {pendingGuard?:{generation:string;deadline:number}}).pendingGuard;
 if(!p.success||prior?.generation!==job.generation||prior.deadline!==job.deadline||p.data.phase!=="scheduling"||p.data.scheduleId||s.status!=="pending"||s.providerConnectionId)return null;
 if(setupLimit(s).getTime()>Date.now())throw Error("Technical setup handoff still in progress");
 }
 if(reason==="expired_unbound"&&(s.status!=="pending"||s.providerConnectionId||p.success&&!["waiting","scheduling"].includes(p.data.phase)||setupLimit(s).getTime()>Date.now()))return null;
 if(job&&Date.now()<job.deadline*1000)throw Error("Deadline not reached");
 if(p.success&&(p.data.leaseUntil??0)>Date.now())throw Error("Termination already in progress");
 const live=p.success?{...p.data,leaseUntil:Date.now()+90000}:undefined;
 const patch=live?livePatch(s,live):{rowVersion:s.rowVersion+1,contextState:s.contextState};const timing=meetingTiming(s.contextState);
 await tx.update(sessions).set({...patch,...(timing?{contextState:{...patch.contextState as object,meetingTiming:endClock(timing,new Date())}}:{}),status:"ending",processingState:"finalizing",terminationReason:s.terminationReason??(reason==="user_requested"&&(s.contextState as {verdictFinishPendingAt?:string}).verdictFinishPendingAt?"verdict_voice_finished":(job&&p.success&&p.data.phase==="waiting"||reason==="expired_unbound"&&!timing)?"pending_admission_expired":reason==="expired_unbound"||job&&p.success&&p.data.generation!==job.generation||["sdk_destroyed","media_interruption_unverified","provider_closed"].includes(reason)&&s.status==="pending"&&timing&&setupLimit(s).getTime()<=Date.now()?"setup_deadline":reason)}).where(eq(sessions.id,id));
 return {s,p};}));
 if(!claim)return {resolved:true};let connection=claim.s.providerConnectionId;
 try{
 if(!connection&&(!claim.p.success||["waiting","scheduling"].includes(claim.p.data.phase))){await settle(id,null,0,0n,null);return {resolved:true};}
 if(!connection){connection=await findOrphan(id);const recovered=connection;await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id);if(s.providerConnectionId&&s.providerConnectionId!==recovered||s.reconciledAt)throw Error("Orphan binding conflict");await tx.update(sessions).set({providerConnectionId:recovered,providerSessionId:recovered}).where(eq(sessions.id,id));}));}
 console.info("BALDBOSS_TERMINATION_INITIATOR",JSON.stringify({sessionId:id,reason:claim.s.terminationReason??reason,stage:claim.s.currentStage,processing:claim.s.processingState,stageTick:stageGuard?.tickAt??null,absoluteJob:!!job}));
 const observed=await getNapsterReadClient().terminateAndInspect(connection);
 console.info("BALDBOSS_PROVIDER_CLOSURE_OBSERVED",JSON.stringify({sessionId:id,status:observed.status,tagMatches:observed.tags?.baldbossSession===id,tagPresent:observed.tags?.baldbossSession!==undefined,hasCost:typeof observed.cost==="number",hasStartedAt:!!observed.startedAt,hasClosedAt:!!observed.closedAt,closeReason:observed.closeReason?.match(/^[a-zA-Z0-9_-]{1,80}$/)?.[0]??null,closedAt:observed.closedAt??null}));
 const evidence=verifiedSettlement(observed,connection,id);if(!evidence)throw Error("Provider closure or duration unresolved");
 if((claim.s.configSnapshot as {supervisedMode?:unknown}).supervisedMode)await assertProviderInventoryClear(connection);
 const p=reservationPolicy.parse((claim.s.configSnapshot as {reservationPolicy:unknown}).reservationPolicy);
 const seconds=evidence.startedAt!==null?Math.ceil((evidence.closedAt-evidence.startedAt)/p.billingGranularitySeconds)*p.billingGranularitySeconds:0,cost=BigInt(Math.ceil(evidence.cost*1000000));
 // Recover an incomplete private proposal before immutable report publication; never resume a closed provider.
 if(claim.s.currentStage==="pitch")try{await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id);if(s.status!=="ending"||s.providerConnectionId!==connection||s.reconciledAt)return;const [existing]=await tx.select({id:proposalRevisions.id}).from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,id),eq(proposalRevisions.revisionNo,0)));if(existing)return;const c=s.contextState as {pitchCandidate?:unknown;pitchObservations?:{text:string;receivedAt:number}[]};const recovered=recoverPitch({...pitchRecoveryBounds(s,evidence.closedAt*1000),candidate:c.pitchCandidate,brief:s.initialBrief,providerTurns:observed.conversation?.items,browserTurns:c.pitchObservations});if(!recovered)return;await tx.insert(proposalRevisions).values({sessionId:id,revisionNo:0,kind:"original",content:recovered.proposal,summary:recovered.proposal.summary,frozenAt:new Date(),timelineCutoff:s.nextTimelineSequence-1n});await tx.update(sessions).set({contextState:{...s.contextState as object,pitchRecovery:{source:recovered.source,privateCapture:recovered.privateCapture,turnCount:recovered.turnCount},pitchCapturePending:false}}).where(eq(sessions.id,id));await tx.insert(auditLogs).values({actorType:"system",action:"closed-pitch-recovered",resourceType:"session",resourceId:id,outcome:"success",redactedChanges:{source:recovered.source,turnCount:recovered.turnCount}});}));}catch{console.warn("BALDBOSS_CLOSED_PITCH_RECOVERY_UNAVAILABLE",{sessionId:id});}
 // A skipped native title call must not erase the identifiable proposal label. Only use the saved original, and only for an untitled closing session.
 try{await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id);if(s.status!=="ending"||s.reconciledAt||s.title||s.providerConnectionId!==connection)return;const [original]=await tx.select({summary:proposalRevisions.summary}).from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,id),eq(proposalRevisions.revisionNo,0)));const title=proposalTitleExcerpt(original?.summary);if(!title)return;await tx.update(sessions).set({title,rowVersion:s.rowVersion+1,updatedAt:new Date()}).where(eq(sessions.id,id));await tx.insert(auditLogs).values({actorType:"system",action:"session-title-fallback",resourceType:"session",resourceId:id,outcome:"success",redactedChanges:{source:"generic_idea_evaluation_label"}});}));}catch{console.warn("BALDBOSS_TITLE_FALLBACK_UNAVAILABLE",{sessionId:id});}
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
// Expired, never-bound reservations are safe to release on owner retry.
export async function cleanupExpiredUnboundAdmissions(owner:string){const rows=await withDatabase(db=>db.select().from(sessions).where(and(eq(sessions.userId,owner),eq(sessions.status,"pending"))));for(const s of rows){if(!isLiveNapster(s))continue;const p=state(s);if(!s.providerConnectionId&&(!p.success||["waiting","scheduling"].includes(p.data.phase))&&setupLimit(s).getTime()<=Date.now())await endControlledSession(s.id,"expired_unbound",owner);}}
export async function stopAllControlled(){const rows=await withDatabase(db=>db.select().from(sessions).where(inArray(sessions.status,[...unfinishedStatuses])));let resolved=0;for(const row of rows.filter(isLiveNapster)){try{if((await endControlledSession(row.id,"kill_switch")).resolved)resolved++;}catch{/* retain reservation */}}return {total:rows.filter(isLiveNapster).length,resolved};}

export async function recoverClosedHistory(owner:string,id:string,verifiedDetail?:z.infer<typeof sessionSchema>){
 z.uuid().parse(owner);z.uuid().parse(id);
 const prior=await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id,owner);if(!s.reconciledAt||!s.providerClosedAt||s.status!=="completed"||!s.providerConnectionId)throw Error("Settled session required");return s;}));
 const connection=prior.providerConnectionId!;
 const api=getNapsterReadClient(),observed=verifiedDetail??await api.getSession(connection),evidence=verifiedSettlement(observed,connection,id);
 if(!evidence||evidence.startedAt===null||!prior.providerClosedAt||prior.providerClosedAt.getTime()!==Math.round(evidence.closedAt*1000)||prior.chargedCostMicrousd!==BigInt(Math.ceil(evidence.cost*1000000)))throw Error("Closed history binding mismatch");
 let history;
 try{history=await api.getSessionHistory(connection);}catch{
  if(!observed.conversation)throw Error("Provider history unavailable");
  history={items:observed.conversation.items,unsupported:observed.conversation.partial?.unsupported??0,invalidMessages:observed.conversation.partial?.invalidMessages??0,toolEvents:0};
 }
 if(history.invalidMessages&&!history.items.length)throw Error("No valid provider dialogue");
 return withDatabase(db=>db.transaction(async tx=>{
  const {s}=await locked(tx,id,owner);
  if(s.providerConnectionId!==connection||!s.reconciledAt||s.reconciledAt.getTime()!==prior.reconciledAt!.getTime()||s.chargedCostMicrousd!==prior.chargedCostMicrousd)throw Error("Closed history binding changed");
  const oldStatus=(s.contextState as {historyStatus?:string}).historyStatus;
  if(oldStatus==="reconciled"||oldStatus==="partial_stage_attribution"||oldStatus==="partial_history"||oldStatus==="empty_history"&&history.items.length===0)return {status:oldStatus,imported:0,alreadyImported:true};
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
  const historyStatus=history.unsupported||history.invalidMessages?"partial_history":rows.length===0?"empty_history":rows.some(r=>r.stage===null)?"partial_stage_attribution":"reconciled";
  await tx.update(sessions).set({nextTimelineSequence:next,contextState:{...s.contextState as object,historyStatus},rowVersion:s.rowVersion+1,updatedAt:new Date()}).where(eq(sessions.id,id));
  await tx.insert(auditLogs).values({actorType:"system",action:"provider-history-recovered",resourceType:"session",resourceId:id,redactedChanges:{providerConnectionId:connection,historyStatus,imported:rows.length,unattributed:rows.filter(r=>!r.stage).length,invalidMessages:history.invalidMessages,unsupported:history.unsupported,toolEvents:history.toolEvents,controlEvents:history.controlEvents??0},outcome:"success"});
  return {status:historyStatus,imported:rows.length,alreadyImported:false};
 }));
}

export async function recoverScheduledHistory(id:string){
 const prior=await withDatabase(db=>db.transaction(async tx=>{const {s}=await locked(tx,id);return s.reconciledAt&&s.providerClosedAt&&s.providerConnectionId&&s.status==="completed"?s:null;}));
 if(!prior)return;
 const status=(prior.contextState as {historyStatus?:string}).historyStatus;
 if(status==="reconciled"||status==="partial_stage_attribution"||status==="partial_history")return;
 await recoverClosedHistory(prior.userId,id);
}
