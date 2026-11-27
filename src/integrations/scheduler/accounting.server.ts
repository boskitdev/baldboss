import "server-only";
import {eq} from "drizzle-orm";
import {withDatabase} from "@/integrations/database/transaction.server";
import {appConfig,sessions} from "@/integrations/database/schema";
import {schedulerLedger,claimOperation,acknowledge,observeAttempt,reconcileOperation,terminal,type SchedulerLedger} from "./accounting";
import {scheduleDeadline,schedulerConfig,stageBoundaryJob,schedulerLabel,type DeadlineJob} from "./qstash";
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];
export function schedulerCeiling(){return Number(process.env.BALDBOSS_QSTASH_MESSAGE_CEILING??500);}
export async function mutateScheduler<T>(fn:(ledger:SchedulerLedger,tx:Tx)=>Promise<T>|T){return withDatabase(db=>db.transaction(async tx=>{const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");if(!g)throw Error("Missing global configuration");const l=schedulerLedger(g.usagePolicy);const result=await fn(l,tx);await tx.update(appConfig).set({usagePolicy:{...g.usagePolicy as object,schedulerAccounting:l},updatedAt:new Date()}).where(eq(appConfig.id,"global"));return result;}));}
function isolatedFixture(){return process.env.VERCEL_ENV==="preview"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.BALDBOSS_RUN_DB_TESTS==="1";}
export async function publishAccounted(job:DeadlineJob){
 // Existing integration fixtures mock scheduleDeadline and never create paid connections.
 if(isolatedFixture())return scheduleDeadline(job,schedulerConfig());
 if(process.env.VERCEL_ENV!=="production")throw Error("Shared scheduler production-only");
 const claim=await mutateScheduler(async(l,tx)=>{const [s]=await tx.select().from(sessions).where(eq(sessions.id,job.sessionId));if(!s||s.reconciledAt)throw Error("Session unavailable");const live=(s.contextState as {live?:{generation:string;deadline:number}}).live;if(!live||live.generation!==job.generation||live.deadline!==job.deadline)throw Error("Scheduler generation mismatch");if(job.tickAt!==undefined&&stageBoundaryJob(s)?.tickAt!==job.tickAt)throw Error("Stale stage boundary");return claimOperation(l,job);});
 if(!claim.created){if(claim.operation.messageId&&!terminal(claim.operation.state))return claim.operation.messageId;throw Error("Previous scheduler publish unresolved or terminal");}
 let id:string;
 try{id=await scheduleDeadline(job,schedulerConfig());}catch(e){await mutateScheduler(l=>acknowledge(l,job,null));throw e;}
 await mutateScheduler(l=>acknowledge(l,job,id));return id;
}
export async function recordSchedulerCallback(job:DeadlineJob,messageId:string|null,retried:string|null,success=false){if(process.env.VERCEL_ENV!=="production"||!messageId)return;const n=Number(retried??"0");if(!Number.isInteger(n)||n<0||n>3)return;await mutateScheduler(l=>observeAttempt(l,job,messageId,n+1,Date.now(),success));}
function origin(){const u=new URL(process.env.QSTASH_URL??"https://qstash.upstash.io");if(u.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(u.hostname)||u.username||u.password||u.port||u.search||u.hash||u.pathname!=="/")throw Error("Invalid QStash origin");return u.origin;}
async function request(path:string,method="GET"){const token=process.env.QSTASH_TOKEN;if(!token)throw Error("Scheduler unavailable");return fetch(origin()+path,{method,headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});}
export async function reconcileSchedulerOperations(){
 if(process.env.VERCEL_ENV!=="production")throw Error("Production scheduler only");
 const snapshot=await withDatabase(async db=>{const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));return schedulerLedger(g?.usagePolicy);});
 const pending=Object.values(snapshot.allocations).flatMap(a=>Object.values(a.operations)).filter(o=>!terminal(o.state)).slice(0,3);
 let resolved=0;
 for(const o of pending){
  let id=o.messageId;try{
   if(!id){const r=await request("/v2/logs?label="+encodeURIComponent(schedulerLabel(o.job)));if(!r.ok)continue;const data=await r.json(),events=data.events??data.logs;if(!Array.isArray(events)||data.cursor)continue;const ids=[...new Set<string>(events.filter((e:{state?:string;messageId?:string})=>e.state==="CREATED"&&typeof e.messageId==="string").map((e:{messageId:string})=>e.messageId))];if(ids.length!==1)continue;id=ids[0];const recovered=id;await mutateScheduler(l=>acknowledge(l,o.job,recovered));}
   const [s]=await withDatabase(db=>db.select().from(sessions).where(eq(sessions.id,o.job.sessionId)));
   const obsolete=!!s?.reconciledAt||!!(s?.status==="active"&&o.job.tickAt!==undefined&&stageBoundaryJob(s)?.tickAt!==o.job.tickAt);
   if(obsolete&&o.state!=="cancel_requested"){const r=await request("/v2/messages/"+encodeURIComponent(id),"DELETE");if(r.ok||r.status===404)await mutateScheduler(l=>{const a=l.allocations[o.job.sessionId];const current=Object.values(a?.operations??{}).find(x=>x.messageId===id);if(current&&!terminal(current.state))current.state="cancel_requested";});}
   const r=await request("/v2/logs?messageId="+encodeURIComponent(id));if(!r.ok)continue;const data=await r.json(),events=data.events??data.logs;if(!Array.isArray(events)||data.cursor)continue;
   const rows=events.filter((e:{messageId?:string})=>e.messageId===id);
   const end=rows.find((e:{state?:string})=>["DELIVERED","FAILED","CANCELLED"].includes(e.state??""));if(!end)continue;
   // An entire retained lifecycle including CREATED is required; missing evidence keeps the full reservation.
   if(!rows.some((e:{state?:string})=>e.state==="CREATED"))continue;
   const times=rows.filter((e:{state?:string})=>e.state==="ACTIVE").map((e:{time?:number;timestamp?:number})=>e.time??e.timestamp);if(times.some((t:unknown)=>typeof t!=="number"||!Number.isFinite(t)))continue;const attempts=new Set(times).size;
   if(end.state!=="CANCELLED"&&attempts===0)continue;
   await mutateScheduler(l=>reconcileOperation(l,o.job,id,end.state==="DELIVERED"?"delivered":end.state==="FAILED"?"failed":"cancelled",attempts));resolved++;
  }catch{/* keep uncertain capacity; no republish or cancellation credit */}
 }
 return {checked:pending.length,resolved};
}
