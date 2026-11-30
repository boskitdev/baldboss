import {z} from "zod";
export const PENDING_ADMISSION_SECONDS=120;
export const SETUP_SECONDS=40,INTEGRATION_ACTIVE_SECONDS=120,OUTER_RESERVE_SECONDS=30;
const policy=z.object({version:z.literal(1),setupSeconds:z.number().int().positive(),activeSeconds:z.number().int().positive(),outerReserveSeconds:z.number().int().positive()});
const timing=z.object({setupStartedAt:z.iso.datetime().optional(),setupDeadlineAt:z.iso.datetime(),activeStartAt:z.iso.datetime().optional(),activeDeadlineAt:z.iso.datetime().optional(),userEndAt:z.iso.datetime().optional(),providerBillableSeconds:z.number().int().nonnegative().optional()});
export type MeetingTiming=z.infer<typeof timing>;
export type ClockPolicy=z.infer<typeof policy>;
export function clockPolicy(snapshot:unknown){const p=policy.safeParse((snapshot as {meetingClock?:unknown})?.meetingClock);return p.success?p.data:null;}
export function meetingTiming(context:unknown){const t=timing.safeParse((context as {meetingTiming?:unknown})?.meetingTiming);return t.success?t.data:null;}
export function newClock(activeSeconds:number):ClockPolicy{return policy.parse({version:1,setupSeconds:SETUP_SECONDS,activeSeconds,outerReserveSeconds:OUTER_RESERVE_SECONDS});}
export function setupTiming(admitted:Date,p:ClockPolicy):MeetingTiming{return {setupStartedAt:admitted.toISOString(),setupDeadlineAt:new Date(admitted.getTime()+p.setupSeconds*1000).toISOString()};}
export function activateClock(t:MeetingTiming,p:ClockPolicy,now:Date,outer:Date):MeetingTiming{
 if(t.activeStartAt)return t;
 if(now.getTime()>=Date.parse(t.setupDeadlineAt))throw Error("Setup deadline elapsed");
 const activeEnd=now.getTime()+p.activeSeconds*1000;
 if(activeEnd+p.outerReserveSeconds*1000>outer.getTime())throw Error("Insufficient outer reserve");
 return {...t,activeStartAt:now.toISOString(),activeDeadlineAt:new Date(activeEnd).toISOString()};
}
export function endClock(t:MeetingTiming,at:Date):MeetingTiming{
 if(t.userEndAt)return t;
 return {...t,userEndAt:new Date(Math.min(at.getTime(),t.activeDeadlineAt?Date.parse(t.activeDeadlineAt):Infinity)).toISOString()};
}
export function userCharge(t:MeetingTiming,providerClosed:Date|null){
 if(!t.activeStartAt)return 0;
 const start=Date.parse(t.activeStartAt),end=Math.min(Date.parse(t.userEndAt??t.activeDeadlineAt??t.activeStartAt),Date.parse(t.activeDeadlineAt??t.activeStartAt),providerClosed?.getTime()??Infinity);
 return Math.max(0,Math.ceil((end-start)/1000));
}
export function activeLimit(s:{contextState:unknown;configSnapshot:unknown;expiresAt:Date}):Date{
 const t=meetingTiming(s.contextState);
 if(clockPolicy(s.configSnapshot)&&t?.activeDeadlineAt)return new Date(t.activeDeadlineAt);
 return s.expiresAt;
}
export function setupLimit(s:{contextState:unknown;configSnapshot:unknown;expiresAt:Date}):Date{
 const t=meetingTiming(s.contextState);return clockPolicy(s.configSnapshot)&&t?new Date(t.setupDeadlineAt):s.expiresAt;
}

// Waiting is not a technical setup phase. No provider or user clock runs here.
export function pendingAdmissionDeadline(now:Date){return new Date(Math.ceil((now.getTime()+PENDING_ADMISSION_SECONDS*1000)/1000)*1000);}
export function pendingAdmissionAt(context:unknown){const v=(context as {pendingAdmissionDeadlineAt?:unknown})?.pendingAdmissionDeadlineAt;return typeof v==="string"&&Number.isFinite(Date.parse(v))?new Date(v):null;}
export function beginTechnicalSetup(context:unknown,p:ClockPolicy,now:Date){const pending=pendingAdmissionAt(context);if(!pending||now>=pending||meetingTiming(context))throw Error("Admission expired or setup already started");return {timing:setupTiming(now,p),expiresAt:new Date(now.getTime()+(p.setupSeconds+p.activeSeconds+p.outerReserveSeconds)*1000)};}
