import {describe,it,expect} from "vitest";
import {currentSchedulerTick,stageBoundaryJob} from "@/integrations/scheduler/qstash";
import {newClock,setupTiming,activateClock} from "@/modules/sessions/meeting-clock";
const id="0af083ff-adfe-4c44-b685-9c9a8b0598c6", generation="f0aa5247-6d3d-4c18-92ef-a63f7c2a5a25";
const admitted=new Date("2026-11-27T14:01:21.348Z"),claim=new Date("2026-11-27T14:01:38.779Z"),clock=newClock(120);
const expiresAt=new Date(admitted.getTime()+190000),deadline=Math.floor(expiresAt.getTime()/1000);
const timing=setupTiming(admitted,clock),active=activateClock(timing,clock,claim,expiresAt);
const tick=(iso:string)=>Math.ceil(Date.parse(iso)/1000);
const job=(tickAt:number)=>({sessionId:id,generation,deadline,tickAt});
const live={generation,deadline,phase:"bound",scheduleId:"msg_test"};
const pending={id,status:"pending",budgetPool:"reserve",currentStage:"pitch",processingState:"idle",expiresAt,stageDeadlineAt:null,processingDeadlineAt:null,configSnapshot:{providerMode:"napster",supervisedMode:"evaluation",meetingClock:clock,reservationPolicy:{finalizationReserveSeconds:15}},contextState:{live,meetingTiming:timing,readyClaim:claim.toISOString()}};
describe("readiness scheduler regression — actual 2026-11-27 failure",()=>{
 it("accepts pending setup protection in full evaluation mode",()=>expect(currentSchedulerTick(pending,job(tick(timing.setupDeadlineAt)))).toBe(true));
 it("accepts the server-claimed active deadline before active transition",()=>expect(currentSchedulerTick(pending,job(tick(active.activeDeadlineAt!)))).toBe(true));
 it("rejects unclaimed, wrong generation and arbitrary pending active ticks",()=>{
  expect(currentSchedulerTick({...pending,contextState:{...pending.contextState,readyClaim:""}},job(tick(active.activeDeadlineAt!)))).toBe(false);
  expect(currentSchedulerTick(pending,{...job(tick(active.activeDeadlineAt!)),generation:id})).toBe(false);
  expect(currentSchedulerTick(pending,job(tick(active.activeDeadlineAt!)-1))).toBe(false);
 });
 it("keeps independent active stop while stage tick differs, rejects stale setup",()=>{
  const s={...pending,status:"active",stageDeadlineAt:new Date(claim.getTime()+40000),contextState:{...pending.contextState,meetingTiming:active}};
  expect(currentSchedulerTick(s,job(tick(active.activeDeadlineAt!)))).toBe(true);
  expect(currentSchedulerTick(s,stageBoundaryJob(s)!)).toBe(true);
  expect(currentSchedulerTick(s,job(tick(timing.setupDeadlineAt)))).toBe(false);
 });
});
