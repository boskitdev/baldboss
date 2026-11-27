import {describe,it,expect} from "vitest";
import {newClock,setupTiming,activateClock,endClock,userCharge,activeLimit} from "../../src/modules/sessions/meeting-clock";
import {activeReservation} from "../../src/modules/sessions/controlled-policy";
import {stageBoundaryJob} from "../../src/integrations/scheduler/qstash";
import {reserveScheduler,schedulerLedger,schedulerTotals} from "../../src/integrations/scheduler/accounting";
const at=(ms:number)=>new Date(1795785600000+ms);
const clock=newClock(120),setup=setupTiming(at(0),clock),outer=at(190000);
describe("separate setup, active and provider clocks",()=>{
 it("charges zero user seconds after setup failure even if provider bills",()=>{expect(userCharge(endClock(setup,at(30000)),at(38000))).toBe(0);});
 it("starts active time at readiness not provider started; end is immutable and closure delay is excluded",()=>{const t=activateClock(setup,clock,at(24000),outer);expect(t.activeDeadlineAt).toBe(at(144000).toISOString());expect(activateClock(t,clock,at(28000),outer)).toEqual(t);const ended=endClock(t,at(68000));expect(endClock(ended,at(80000))).toEqual(ended);expect(userCharge(ended,at(80000))).toBe(44);expect(userCharge(ended,at(65000))).toBe(41);});
 it("caps user time at active boundary even when provider closes late",()=>{const t=activateClock(setup,clock,at(24000),outer);expect(userCharge(endClock(t,at(170000)),at(188000))).toBe(120);expect(()=>activateClock(setup,clock,at(40000),outer)).toThrow();expect(()=>activateClock(setup,clock,at(24000),at(150000))).toThrow();});
 it("keeps active stop independent of the fixed outer stop and legacy stage behavior",()=>{const t=activateClock(setup,clock,at(24000),outer);const id="9f24be98-a9c5-4d2d-a4cd-fcfc5f432a7d",generation="e62cffb8-b7bb-4d77-af77-4998f8075701";const s={id,budgetPool:"reserve",status:"active",currentStage:"pitch",processingState:"idle",stageDeadlineAt:at(64000),processingDeadlineAt:null,expiresAt:outer,configSnapshot:{providerMode:"napster",supervisedMode:"smoke",meetingClock:clock,reservationPolicy:{finalizationReserveSeconds:15}},contextState:{meetingTiming:t,live:{generation,deadline:Math.floor(outer.getTime()/1000)}}};expect(activeLimit(s)).toEqual(at(144000));expect(stageBoundaryJob(s)?.tickAt).toBe(Math.floor(at(144000).getTime()/1000));expect(stageBoundaryJob(s)?.deadline).toBe(Math.floor(outer.getTime()/1000));});
 it("reserves 120 user seconds separately and includes two extra independent jobs in scheduler capacity",()=>{expect(activeReservation("smoke").reserveSeconds).toBe(120);const l=schedulerLedger({});l.externalVerified=true;const id="9f24be98-a9c5-4d2d-a4cd-fcfc5f432a7d";expect(schedulerTotals(reserveScheduler(l,id,500,52)).reserved).toBe(52);});
});
