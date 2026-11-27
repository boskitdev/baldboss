import {z} from "zod";
import {deadlineJob,type DeadlineJob} from "./qstash";
const integer=z.number().int().nonnegative().max(1000000);
const operation=z.object({job:deadlineJob,messageId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).nullable(),state:z.enum(["claimed","published","unknown","cancel_requested","delivered","cancelled","failed"]),attempts:integer.max(4),observedAt:z.number().int().positive().optional()});
const allocation=z.object({unused:integer.max(44),closed:z.boolean(),operations:z.record(z.string(),operation)});
const schema=z.object({windowId:z.literal("conservative-unreset-v1"),externalObserved:integer,externalVerified:z.boolean(),allocations:z.record(z.uuid(),allocation),lastCallback:z.number().int().positive().optional()});
export type SchedulerLedger=z.infer<typeof schema>;
export const SAFETY_MARGIN=50,SESSION_ENVELOPE=44,ATTEMPTS=4;
export function schedulerLedger(policy:unknown):SchedulerLedger{
 const value=(policy as {schedulerAccounting?:unknown})?.schedulerAccounting;
 return value===undefined?{windowId:"conservative-unreset-v1",externalObserved:0,externalVerified:false,allocations:{}}:schema.parse(value);
}
export function terminal(state:string){return ["delivered","cancelled","failed"].includes(state);}
export function schedulerTotals(l:SchedulerLedger,ceiling=500){
 if(!Number.isInteger(ceiling)||ceiling<50||ceiling>500)throw Error("Invalid scheduler ceiling");
 let consumed=l.externalObserved,reserved=0,active=0,unresolved=0;
 for(const a of Object.values(l.allocations)){reserved+=a.unused;for(const o of Object.values(a.operations)){consumed+=o.attempts;if(!terminal(o.state)){reserved+=ATTEMPTS-o.attempts;active++;if(o.state==="unknown"||o.state==="claimed"||o.state==="cancel_requested")unresolved++;}}}
 return {ceiling,consumed,reserved,active,unresolved,available:Math.max(0,ceiling-SAFETY_MARGIN-consumed-reserved),externalVerified:l.externalVerified,lastCallback:l.lastCallback??null,windowId:l.windowId};
}
export function reserveScheduler(l:SchedulerLedger,id:string,ceiling:number){z.uuid().parse(id);if(l.allocations[id])return l;if(!l.externalVerified||schedulerTotals(l,ceiling).available<SESSION_ENVELOPE)throw Error("Scheduler capacity unverified or exhausted");l.allocations[id]={unused:SESSION_ENVELOPE,closed:false,operations:{}};return l;}
export function operationKey(job:DeadlineJob){return job.generation+(job.tickAt===undefined?":absolute":":tick:"+job.tickAt);}
export function claimOperation(l:SchedulerLedger,job:DeadlineJob){deadlineJob.parse(job);const a=l.allocations[job.sessionId];if(!a||a.closed)throw Error("Scheduler allocation unavailable");const key=operationKey(job),prior=a.operations[key];if(prior){if(JSON.stringify(prior.job)!==JSON.stringify(job))throw Error("Operation conflict");return {created:false,operation:prior};}
 if(a.unused<ATTEMPTS)throw Error("Scheduler reservation exhausted");if(job.tickAt!==undefined&&a.unused<=ATTEMPTS*2)throw Error("Recovery capacity protected");
 a.unused-=ATTEMPTS;const op: z.infer<typeof operation>={job,messageId:null,state:"claimed",attempts:0};a.operations[key]=op;return {created:true,operation:op};}
export function acknowledge(l:SchedulerLedger,job:DeadlineJob,messageId:string|null){const o=l.allocations[job.sessionId]?.operations[operationKey(job)];if(!o)throw Error("Unknown operation");if(messageId){if(!/^[A-Za-z0-9_-]{1,200}$/.test(messageId)||o.messageId&&o.messageId!==messageId)throw Error("Message binding conflict");o.messageId=messageId;if(!terminal(o.state))o.state="published";}else if(o.state==="claimed")o.state="unknown";return l;}
export function observeAttempt(l:SchedulerLedger,job:DeadlineJob,messageId:string,attempts:number,at:number,success=false){const o=l.allocations[job.sessionId]?.operations[operationKey(job)];if(!o||o.messageId!==messageId||!Number.isInteger(attempts)||attempts<1||attempts>ATTEMPTS)return l;if(!terminal(o.state)){o.attempts=Math.max(o.attempts,attempts);o.observedAt=at;}if(success)l.lastCallback=Math.max(l.lastCallback??0,at);return l;}
export function reconcileOperation(l:SchedulerLedger,job:DeadlineJob,messageId:string,state:"delivered"|"cancelled"|"failed",attempts:number){const a=l.allocations[job.sessionId],o=a?.operations[operationKey(job)];if(!o||o.messageId!==messageId||!Number.isInteger(attempts)||attempts<o.attempts||attempts>ATTEMPTS)throw Error("Unverified scheduler settlement");if(terminal(o.state)){if(o.state!==state||o.attempts!==attempts)throw Error("Scheduler settlement conflict");return l;}
 // Cancellation never refunds consumed attempts. Free only unused future exposure, returning it to an active session.
 if(!a.closed)a.unused+=ATTEMPTS-attempts;o.attempts=attempts;o.state=state;return l;}
export function closeScheduler(l:SchedulerLedger,id:string){const a=l.allocations[id];if(a){a.closed=true;a.unused=0;}return l;}
