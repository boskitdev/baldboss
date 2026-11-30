import {publicOrigin,publicReleaseReady,isLiveNapster} from "@/modules/sessions/public-execution";
import "server-only";
import {stagingDeployment,stagingActivated} from "@/modules/sessions/execution-policy";
import {eq} from "drizzle-orm";
import {withDatabase} from "@/integrations/database/transaction.server";
import {appConfig,sessions} from "@/integrations/database/schema";
import {schedulerLedger,claimOperation,acknowledge,observeAttempt,reconcileOperation,terminal,recoverPublishedId,inspectTerminalLogs,operationKey,type SchedulerLedger} from "./accounting";
import {scheduleDeadline,schedulerConfig,currentSchedulerTick,schedulerLabel,legacySchedulerLabel,schedulerPublishDiagnostic,type DeadlineJob} from "./qstash";
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];
export function schedulerCeiling(){return Number(process.env.BALDBOSS_QSTASH_MESSAGE_CEILING??500);}
export async function mutateScheduler<T>(fn:(ledger:SchedulerLedger,tx:Tx)=>Promise<T>|T){return withDatabase(db=>db.transaction(async tx=>{const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");if(!g)throw Error("Missing global configuration");const l=schedulerLedger(g.usagePolicy);const result=await fn(l,tx);await tx.update(appConfig).set({usagePolicy:{...g.usagePolicy as object,schedulerAccounting:l},updatedAt:new Date()}).where(eq(appConfig.id,"global"));return result;}));}
function isolatedFixture(){return process.env.VERCEL_ENV==="preview"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.BALDBOSS_RUN_DB_TESTS==="1";}
export async function publishAccounted(job:DeadlineJob){
 // Existing integration fixtures mock scheduleDeadline and never create paid connections.
 if(isolatedFixture())return scheduleDeadline(job,schedulerConfig());
 if(!stagingDeployment()&&!publicOrigin())throw Error("Scheduler execution environment unavailable");
 const claim=await mutateScheduler(async(l,tx)=>{const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global"));const [s]=await tx.select().from(sessions).where(eq(sessions.id,job.sessionId));if(!s||s.reconciledAt||!isLiveNapster(s))throw Error("Session unavailable");if(s.budgetPool==="reserve"?!stagingActivated(g?.usagePolicy):!publicReleaseReady(g))throw Error("Live execution not activated");const live=(s.contextState as {live?:{generation:string;deadline:number}}).live;if(!live||live.generation!==job.generation||live.deadline!==job.deadline)throw Error("Scheduler generation mismatch");if(job.tickAt!==undefined&&!currentSchedulerTick(s,job))throw Error("Stale stage boundary");return claimOperation(l,job);});
 if(!claim.created){if(claim.operation.messageId&&!terminal(claim.operation.state))return claim.operation.messageId;throw Error("Previous scheduler publish unresolved or terminal");}
 let id:string;
 try{id=await scheduleDeadline(job,schedulerConfig());}catch(e){console.warn("BALDBOSS_SCHEDULER_PUBLISH_FAILED",JSON.stringify({sessionId:job.sessionId,kind:job.tickAt===undefined?"absolute":"stage",...schedulerPublishDiagnostic(e)}));await mutateScheduler(l=>acknowledge(l,job,null));throw e;}
 await mutateScheduler(l=>acknowledge(l,job,id));return id;
}
export async function recordSchedulerCallback(job:DeadlineJob,messageId:string|null,retried:string|null,success=false){if(!stagingDeployment()&&!publicOrigin()||!messageId)return;const n=Number(retried??"0");if(!Number.isInteger(n)||n<0||n>3)return;await mutateScheduler(l=>observeAttempt(l,job,messageId,n+1,Date.now(),success));}
function origin(){const u=new URL(process.env.QSTASH_URL??"https://qstash.upstash.io");if(u.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(u.hostname)||u.username||u.password||u.port||u.search||u.hash||u.pathname!=="/")throw Error("Invalid QStash origin");return u.origin;}
async function request(path:string,method="GET",timeoutMs=10000){const token=process.env.QSTASH_TOKEN;if(!token)throw Error("Scheduler unavailable");return fetch(origin()+path,{method,headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(timeoutMs)});}
export async function reconcileSchedulerOperations(options:{closedOnly?:boolean;limit?:number}={}){
 if(!stagingDeployment()&&!publicOrigin())throw Error("Scheduler environment unavailable");
 const snapshot=await withDatabase(async db=>{const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));return schedulerLedger(g?.usagePolicy);});
 const pending=Object.values(snapshot.allocations).filter(a=>!options.closedOnly||a.closed).flatMap(a=>Object.values(a.operations)).filter(o=>!terminal(o.state)).sort((a,b)=>(options.closedOnly?Number(!!b.messageId)-Number(!!a.messageId):0)||(a.checkedAt??0)-(b.checkedAt??0)).slice(0,Math.max(1,Math.min(6,options.limit??3)));
 let resolved=0;
 await Promise.all(pending.map(async o=>{
  let id=o.messageId;try{
   if(!id){const response=await request("/v2/logs?label="+encodeURIComponent(schedulerLabel(o.job))+"&label="+encodeURIComponent(legacySchedulerLabel(o.job)));if(!response.ok)return;const recovered=recoverPublishedId(await response.json());if(!recovered)return;id=recovered;await mutateScheduler(l=>acknowledge(l,o.job,recovered));}
   const [s]=await withDatabase(db=>db.select().from(sessions).where(eq(sessions.id,o.job.sessionId)));
   const currentLive=(s?.contextState as {live?:{generation?:string;scheduleId?:string}}|undefined)?.live;const obsolete=!!s?.reconciledAt||!!(currentLive?.scheduleId&&currentLive.generation!==o.job.generation)||!!(s?.status==="active"&&o.job.tickAt!==undefined&&!currentSchedulerTick(s,o.job));
   if(obsolete&&o.state!=="cancel_requested"){const r=await request("/v2/messages/"+encodeURIComponent(id),"DELETE");if(r.ok||r.status===404)await mutateScheduler(l=>{const a=l.allocations[o.job.sessionId];const current=Object.values(a?.operations??{}).find(x=>x.messageId===id);if(current&&!terminal(current.state))current.state="cancel_requested";});}
   if(!id)return;const messageId=id;const response=await request("/v2/logs?messageId="+encodeURIComponent(messageId));if(!response.ok)return;const evidence=inspectTerminalLogs(await response.json(),messageId);if(!evidence)return;
   await mutateScheduler(l=>reconcileOperation(l,o.job,messageId,evidence.state,evidence.attempts));resolved++;
  }catch{/* keep uncertain capacity; no republish or cancellation credit */}finally{try{await mutateScheduler(l=>{const current=l.allocations[o.job.sessionId]?.operations[operationKey(o.job)];if(current&&!terminal(current.state))current.checkedAt=Date.now();});}catch{/* preserve reservation */}}
 }));
 return {checked:pending.length,resolved};
}

// A lost acknowledgement may still have created a job. Inspect its exact dedup label, bound to the current generation; never free uncertain attempts.
export async function recoverStagePublication(job:DeadlineJob){
 if(!stagingDeployment()&&!publicOrigin()||job.tickAt===undefined||job.tickAt*1000<=Date.now()+1000)return false;
 for(let i=0;i<2;i++){
  const left=job.tickAt*1000-Date.now()-1000;if(left<=0)return false;const result=await request("/v2/logs?label="+encodeURIComponent(schedulerLabel(job)),"GET",Math.min(1500,left));
  if(result.ok){const id=recoverPublishedId(await result.json());if(id){
   const accepted=await mutateScheduler(async(l,tx)=>{const [s]=await tx.select().from(sessions).where(eq(sessions.id,job.sessionId));const o=l.allocations[job.sessionId]?.operations[operationKey(job)];if(!s||s.reconciledAt||!currentSchedulerTick(s,job)||!o||terminal(o.state))return false;acknowledge(l,job,id);return true;});if(accepted)return true;
  }}
  if(i===0&&job.tickAt*1000>Date.now()+1500)await new Promise(r=>setTimeout(r,300));
 }return false;
}
