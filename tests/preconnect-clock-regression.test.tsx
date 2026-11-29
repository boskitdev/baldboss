import {describe,it,expect,vi} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {beginTechnicalSetup,meetingTiming,newClock,pendingAdmissionDeadline,activateClock,endClock,userCharge} from "@/modules/sessions/meeting-clock";
import {createOpeningOperation} from "@/modules/sessions/voice-orchestration";
import {createReadinessConfirmation,mediaReadinessSatisfied} from "@/modules/sessions/readiness";
import {MeetingTimer,MeetingWorkspace,UserParticipant,ResearchStatus,EvaluationScorecard} from "@/modules/sessions/components/meeting-workspace";
import {meetingEndLabel} from "@/modules/sessions/presentation";
import {researchLabel} from "@/modules/sessions/research-checkpoint";
import {schedulerLedger,reserveScheduler,claimOperation,acknowledge,schedulerTotals} from "@/integrations/scheduler/accounting";
import {randomUUID} from "node:crypto";
const base=Date.parse("2026-11-29T09:13:50.457Z"),at=(ms:number)=>new Date(base+ms);
describe("pre-connect clock regression — 87787e98",()=>{
 it("does not spend 24 seconds of waiting from the 40s technical window",async()=>{
 const clock=newClock(225),ctx={pendingAdmissionDeadlineAt:pendingAdmissionDeadline(at(0)).toISOString()};
 expect(meetingTiming(ctx)).toBeNull();
 const setup=beginTechnicalSetup(ctx,clock,at(24000));
 expect(Date.parse(setup.timing.setupDeadlineAt)-at(24000).getTime()).toBe(40000);
 expect(setup.expiresAt.getTime()-at(24000).getTime()).toBe(295000);
 const op=createOpeningOperation(()=>{});await op.request(async()=>{},()=>true);op.bossSpeech(true,false,at(38000).getTime());op.bossTranscript("Let’s dive right in");op.bossSpeech(false,false,at(43000).getTime());expect(op.state()).toBe("speech_observed");op.sample({bossTalking:false,userTalking:false},at(44500).getTime(),true);expect(op.state()).toBe("completed");
 expect(mediaReadinessSatisfied({initialized:true,videoReady:true,avatarReady:true,boundId:"fixture",media:{muted:false,audioMuted:false}})).toBe(true);
 let committed:ReturnType<typeof activateClock>|undefined;const c=createReadinessConfirmation({deadline:()=>Date.parse(setup.timing.setupDeadlineAt),now:()=>at(45000).getTime(),onState:()=>{},confirm:async()=>{committed=activateClock(setup.timing,clock,at(45000),setup.expiresAt);}});
 expect(await c.run()).toBe(true);expect(committed?.activeStartAt).toBe(at(45000).toISOString());
 expect(userCharge(endClock(setup.timing,at(45000)),at(45000))).toBe(0);
 expect(activateClock(committed!,clock,at(60000),setup.expiresAt)).toEqual(committed);
 expect(()=>beginTechnicalSetup({...ctx,meetingTiming:setup.timing},clock,at(25000))).toThrow();
 expect(()=>beginTechnicalSetup(ctx,clock,new Date(ctx.pendingAdmissionDeadlineAt))).toThrow();
 expect(()=>activateClock(setup.timing,clock,at(64000),setup.expiresAt)).toThrow();
 });
 it("does not fabricate opening completion; near deadline only bidirectional speech can supersede",async()=>{
 const op=createOpeningOperation(()=>{});await op.request(async()=>{},()=>true);op.bossTranscript("Hello");op.bossSpeech(true,false,1000);op.recoverBidirectional(10000,4000);expect(op.state()).toBe("speech_observed");op.userPitch("Hi boss");op.recoverBidirectional(10000,4000,true);expect(op.state()).toBe("speech_observed");op.recoverBidirectional(10000,4000,false);expect(op.state()).toBe("superseded");
 const silent=createOpeningOperation(()=>{});silent.userPitch("Hi boss");silent.recoverBidirectional(10000,4000);expect(silent.state()).toBe("pending");
 });
 it("reserves additional retry capacity and preserves accounting across generations",()=>{
 const id=randomUUID(),old={sessionId:id,generation:randomUUID(),deadline:100},next={sessionId:id,generation:randomUUID(),deadline:300},setup={...next,tickAt:140};const l=schedulerLedger({});l.externalVerified=true;reserveScheduler(l,id,500,88);
 for(const j of [old,next,setup]){expect(claimOperation(l,j).created).toBe(true);acknowledge(l,j,"msg_"+j.generation+(('tickAt' in j?j.tickAt:undefined)??""));}
 expect(claimOperation(l,next).created).toBe(false);expect(schedulerTotals(l).consumed).toBe(3);expect(schedulerTotals(l).reserved).toBe(85);
 });
 it("shows pending, setup timeout, normal completion and reconciliation without terminal timers",()=>{
 expect(meetingEndLabel("setup_deadline",false)).toContain("Setup timed out");expect(meetingEndLabel("pending_admission_expired",false)).toContain("No meeting was connected");expect(meetingEndLabel("sdk_destroyed",false)).toContain("media interruption");expect(meetingEndLabel("verdict_deadline",true)).toBe("Meeting completed.");
 const render=(status:string,waiting=false)=>renderToStaticMarkup(<MeetingTimer stage="pitch" processing="idle" status={status} remaining={38} allowance={225} available={600} waiting={waiting}/>);
 expect(render("pending",true)).toContain("Not started");expect(render("pending")).toContain("Setup");for(const status of ["completed","cancelled","failed","expired","ending"]){expect(render(status)).not.toMatch(/38s|225s|600s/);}
 });
 it("keeps passive research only in the scorecard and no empty participant caption",()=>{
 const u=renderToStaticMarkup(<UserParticipant initials="AB" media={null} scoring={false}/>);expect(u).not.toContain("<p");
 const active=renderToStaticMarkup(<UserParticipant initials="AB" media={{muted:false,audioMuted:false,bossTalking:false,userTalking:true}} scoring={false}/>);expect(active).toContain("Listening");
 const layout=renderToStaticMarkup(<MeetingWorkspace header={<h2>Meeting</h2>} video={<div>Boss</div>} participant={<div>You</div>} conversation={<div>Conversation</div>} decisions={null} scorecard={<EvaluationScorecard criteria={[]}><ResearchStatus findings={[]} state={researchLabel({state:"eligible"})}/></EvaluationScorecard>} controls={null}/>);
 expect(layout).not.toContain('role="status"');expect(layout.indexOf("External evidence check pending")).toBeGreaterThan(layout.indexOf('aria-label="Research"'));
 });
});
