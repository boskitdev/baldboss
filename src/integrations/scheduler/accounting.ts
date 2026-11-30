import {z} from "zod";
import {deadlineJob,type DeadlineJob} from "./qstash";
const integer=z.number().int().nonnegative().max(1000000);
const operation=z.object({job:deadlineJob,messageId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).nullable(),state:z.enum(["claimed","published","unknown","cancel_requested","delivered","cancelled","failed"]),attempts:integer.max(4),checkedAt:z.number().int().positive().optional(),observedAt:z.number().int().positive().optional()});
const allocation=z.object({unused:integer.max(88),closed:z.boolean(),operations:z.record(z.string(),operation)});
const windowFields=z.object({windowId:z.string().min(1).max(100),externalObserved:integer,externalVerified:z.boolean(),allocations:z.record(z.uuid(),allocation),lastCallback:z.number().int().positive().optional(),resetAt:z.iso.datetime().optional()});
const archivedWindow=windowFields.extend({archivedAt:z.iso.datetime(),evidence:z.string().max(300)});
const schema=windowFields.extend({history:z.array(archivedWindow).optional()});
export type SchedulerLedger=z.infer<typeof schema>;
export const SAFETY_MARGIN=50,SESSION_ENVELOPE=44,ATTEMPTS=4;
export function schedulerLedger(policy:unknown):SchedulerLedger{
 const value=(policy as {schedulerAccounting?:unknown})?.schedulerAccounting;
 return value===undefined?{windowId:"conservative-unreset-v1",externalObserved:0,externalVerified:false,allocations:{}}:schema.parse(value);
}
export function terminal(state:string){return ["delivered","cancelled","failed"].includes(state);}
export function schedulerTotals(l:SchedulerLedger,ceiling=500){
 if(!Number.isInteger(ceiling)||ceiling<50||ceiling>1000)throw Error("Invalid scheduler ceiling");
 let consumed=l.externalObserved,reserved=0,active=0,unresolved=0;
 for(const a of Object.values(l.allocations)){reserved+=a.unused;for(const o of Object.values(a.operations)){consumed+=o.attempts;if(!terminal(o.state)){reserved+=ATTEMPTS-o.attempts;active++;if(o.state==="unknown"||o.state==="claimed"||o.state==="cancel_requested")unresolved++;}}}
 return {ceiling,consumed,reserved,active,unresolved,available:Math.max(0,ceiling-SAFETY_MARGIN-consumed-reserved),externalVerified:l.externalVerified,lastCallback:l.lastCallback??null,windowId:l.windowId};
}
export function reserveScheduler(l:SchedulerLedger,id:string,ceiling:number,envelope=SESSION_ENVELOPE){z.uuid().parse(id);if(![SESSION_ENVELOPE,52,56,64,72,84,88].includes(envelope))throw Error("Invalid scheduler envelope");if(l.allocations[id])return l;if(!l.externalVerified||schedulerTotals(l,ceiling).available<envelope)throw Error("Scheduler capacity unverified or exhausted");l.allocations[id]={unused:envelope,closed:false,operations:{}};return l;}
export function operationKey(job:DeadlineJob){return job.generation+(job.tickAt===undefined?":absolute":":tick:"+job.tickAt);}
export function claimOperation(l:SchedulerLedger,job:DeadlineJob){deadlineJob.parse(job);const a=l.allocations[job.sessionId];if(!a||a.closed)throw Error("Scheduler allocation unavailable");const key=operationKey(job),prior=a.operations[key];if(prior){if(prior.job.sessionId!==job.sessionId||prior.job.generation!==job.generation||prior.job.deadline!==job.deadline||prior.job.tickAt!==job.tickAt)throw Error("Operation conflict");return {created:false,operation:prior};}
 if(a.unused<ATTEMPTS)throw Error("Scheduler reservation exhausted");if(job.tickAt!==undefined&&a.unused<=ATTEMPTS*2)throw Error("Recovery capacity protected");
 a.unused-=ATTEMPTS;const op: z.infer<typeof operation>={job,messageId:null,state:"claimed",attempts:0};a.operations[key]=op;return {created:true,operation:op};}
export function acknowledge(l:SchedulerLedger,job:DeadlineJob,messageId:string|null){const o=l.allocations[job.sessionId]?.operations[operationKey(job)];if(!o)throw Error("Unknown operation");if(messageId){if(!/^[A-Za-z0-9_-]{1,200}$/.test(messageId)||o.messageId&&o.messageId!==messageId)throw Error("Message binding conflict");o.messageId=messageId;if(!terminal(o.state)){o.state="published";o.attempts=Math.max(1,o.attempts);}}else if(o.state==="claimed")o.state="unknown";return l;}
export function observeAttempt(l:SchedulerLedger,job:DeadlineJob,messageId:string,attempts:number,at:number,success=false){const o=l.allocations[job.sessionId]?.operations[operationKey(job)];if(!o||o.messageId!==messageId||!Number.isInteger(attempts)||attempts<1||attempts>ATTEMPTS)return l;if(!terminal(o.state)){o.attempts=Math.max(o.attempts,attempts);o.observedAt=at;}if(success)l.lastCallback=Math.max(l.lastCallback??0,at);return l;}
export function reconcileOperation(l:SchedulerLedger,job:DeadlineJob,messageId:string,state:"delivered"|"cancelled"|"failed",attempts:number){const a=l.allocations[job.sessionId],o=a?.operations[operationKey(job)];if(!o||o.messageId!==messageId||!Number.isInteger(attempts)||attempts<Math.max(1,o.attempts)||attempts>ATTEMPTS)throw Error("Unverified scheduler settlement");if(terminal(o.state)){if(o.state!==state||o.attempts!==attempts)throw Error("Scheduler settlement conflict");return l;}
 // Cancellation never refunds consumed attempts. Free only unused future exposure, returning it to an active session.
 if(!a.closed)a.unused+=ATTEMPTS-attempts;o.attempts=attempts;o.state=state;return l;}
export function closeScheduler(l:SchedulerLedger,id:string){const a=l.allocations[id];if(a){a.closed=true;a.unused=0;}return l;}

// Only a complete, non-paginated, internally consistent provider log can release retry exposure.
const eventSchema=z.object({messageId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),state:z.string(),time:z.number().finite().optional(),timestamp:z.number().finite().optional()}).passthrough();
function logEvents(data:unknown){const d=z.object({events:z.array(eventSchema).optional(),logs:z.array(eventSchema).optional(),cursor:z.unknown().optional(),nextCursor:z.unknown().optional()}).safeParse(data);if(!d.success||d.data.cursor||d.data.nextCursor)return null;return d.data.events??d.data.logs??null;}
export function recoverPublishedId(data:unknown){const rows=logEvents(data);if(!rows)return null;const ids=[...new Set(rows.map(e=>e.messageId))];return ids.length===1&&rows.some(e=>e.state==="CREATED")?ids[0]:null;}
export function inspectTerminalLogs(data:unknown,id:string){
 const rows=logEvents(data)?.filter(e=>e.messageId===id);if(!rows||!rows.some(e=>e.state==="CREATED"))return null;
 const endings=new Set(rows.filter(e=>["DELIVERED","FAILED","CANCELLED","CANCELED"].includes(e.state)).map(e=>e.state==="CANCELED"?"CANCELLED":e.state));if(endings.size!==1)return null;
 const state=[...endings][0],times=rows.filter(e=>e.state==="ACTIVE").map(e=>e.time??e.timestamp);if(times.some(t=>typeof t!=="number"))return null;const active=new Set(times).size;if(active>ATTEMPTS||state!=="CANCELLED"&&active===0)return null;
 return {state:state==="DELIVERED"?"delivered" as const:state==="FAILED"?"failed" as const:"cancelled" as const,attempts:Math.max(1,active)};
}

// Manual, audited rollover only on a confirmed provider reset; no guessed midnight and no active/unresolved carry-over.
export function rolloverScheduler(l:SchedulerLedger,input:{resetAt:string;externalObserved:number;evidence:string;now?:number}){
 const reset=z.iso.datetime().parse(input.resetAt),t=Date.parse(reset),now=input.now??Date.now(),evidence=z.string().trim().min(12).max(300).parse(input.evidence),external=integer.max(1000).parse(input.externalObserved);
 if(t>now||l.resetAt&&t<=Date.parse(l.resetAt)||l.history?.some(w=>w.resetAt===reset))throw Error("Unverified or non-monotonic provider reset");
 if(Object.values(l.allocations).some(a=>!a.closed||a.unused!==0||Object.values(a.operations).some(o=>!terminal(o.state))))throw Error("Active or unresolved scheduler exposure crosses quota window; retain it");
 const {history,...old}=l;
 return schema.parse({windowId:"provider-attested:"+reset,resetAt:reset,externalObserved:external,externalVerified:true,allocations:{},history:[...(history??[]),{...old,archivedAt:new Date(now).toISOString(),evidence}]});
}

// Expired operations of settled sessions may remain conservatively reserved, without blocking a new session forever.
export function schedulerActivationAvailable(l:SchedulerLedger,ceiling=500,now=Math.floor(Date.now()/1000),envelope=SESSION_ENVELOPE){return l.externalVerified&&schedulerTotals(l,ceiling).available>=envelope&&Object.values(l.allocations).every(a=>a.closed&&Object.values(a.operations).every(o=>terminal(o.state)||o.job.deadline<now));}
