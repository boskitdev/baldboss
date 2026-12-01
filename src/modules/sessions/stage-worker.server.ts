import {finalizedAssessmentCanAdvance} from "./assessment-transition";
import {isLiveNapster} from "./public-execution";
import "server-only";
import {eq,and,desc} from "drizzle-orm";
import {getDatabase} from "@/integrations/database/client.server";
import {sessions,assessments} from "@/integrations/database/schema";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
import {stageBoundaryJob,type DeadlineJob} from "@/integrations/scheduler/qstash";
import {endingPolicy} from "@/config/ending-policy";
import {readEndingState} from "./ending-state";
import {freezePitch,freezeRevision,enterImprovement,enterVerdict,beginPitchCapture,openVerdictDecision,finishChallengeRound,acknowledgePitchWarning,markPitchBoundaryPending} from "./lifecycle.server";
import {finalizeReport} from "@/modules/reports/report.server";
import {endControlledSession,verifyLiveStageProvider} from "./connection.server";
import {recoverPitch,pitchRecoveryBounds} from "./pitch-recovery";
import {proposalSchema} from "@/modules/evaluation/engine";
import {persistAssessment} from "@/modules/evaluation/persistence.server";
import {needsPitchCapture} from "./compact-policy";
import {pitchWarningAt} from "./pitch-boundary";
import {clockPolicy,meetingTiming,activeLimit} from "./meeting-clock";
import {reservationPolicy} from "./admission";
// Only authenticated scheduler ingress invokes this worker. Absolute stop is a separate job.
export async function runStageWatchdog(job:DeadlineJob){
 if(!job.tickAt||Date.now()<job.tickAt*1000)throw Error("Stage tick not due");
 const db=getDatabase(),[s]=await db.select().from(sessions).where(eq(sessions.id,job.sessionId));
 const live=(s?.contextState as {live?:{generation:string;deadline:number}}|undefined)?.live;
 if(!s||!live||live.generation!==job.generation||live.deadline!==job.deadline||!isLiveNapster(s)||s.reconciledAt)return;
 if(Date.now()>=job.deadline*1000){await endControlledSession(s.id,"absolute_deadline",undefined,{sessionId:job.sessionId,generation:job.generation,deadline:job.deadline});return;}
 if(s.status==="ending"||s.status==="disconnected"){await endControlledSession(s.id,"watchdog_reconcile");return;}
 const clock=clockPolicy(s.configSnapshot),timing=meetingTiming(s.contextState);
 if(clock&&timing){if(job.tickAt===Math.ceil(Date.parse(timing.setupDeadlineAt)/1000)){if(s.status==="pending"||s.status==="active"&&!(s.contextState as {activeProtection?:boolean}).activeProtection)await endControlledSession(s.id,"setup_deadline");return;}if(timing.activeDeadlineAt&&job.tickAt===Math.ceil(Date.parse(timing.activeDeadlineAt)/1000)){await endControlledSession(s.id,"active_meeting_deadline");return;}}
 if(!clock&&(s.configSnapshot as {supervisedMode?:string}).supervisedMode==="smoke"&&job.tickAt===job.deadline-15){await endControlledSession(s.id,"supervised_smoke_stop");return;}
 if(s.status==="active"){
  if(!await verifyLiveStageProvider(s))return;
  const boundary=stageBoundaryJob(s);if(!boundary||boundary.tickAt!==job.tickAt)return;
  const p=reservationPolicy.parse((s.configSnapshot as {reservationPolicy:unknown}).reservationPolicy);
  const reserveAt=activeLimit(s).getTime()-p.finalizationReserveSeconds*1000;
  const now=Date.now(),key="watchdog:"+s.rowVersion;
  const extension=(s.contextState as {extensionDecision?:import("./compact-policy").ExtensionDecision}).extensionDecision;
  if(s.currentStage==="pitch"&&s.processingState==="idle"&&extension?.state==="reserved"&&extension.warningDeadline&&Date.parse(extension.warningDeadline)<=now){try{await acknowledgePitchWarning(s.userId,s.id,s.rowVersion,key,extension.id,"bounded_fallback");}catch{const current=(await db.select().from(sessions).where(eq(sessions.id,s.id)))[0];if(current?.status==="active"&&current.rowVersion===s.rowVersion)await beginPitchCapture(s.userId,s.id,s.rowVersion,key+":capture","other_authorized_recovery",extension.id);}return;}
  if(s.currentStage==="pitch"&&s.processingState==="idle"&&!extension&&s.stageDeadlineAt&&s.stageDeadlineAt.getTime()>now){const c=s.contextState as {stageTargetAt?:string;pitchBoundaryChecked?:string;pitchBoundaryPendingAt?:string};const policy=(s.configSnapshot as {meetingPolicy:{optionalTimeStrategy?:string;pitchWarningSeconds:number}}).meetingPolicy;if(policy.optionalTimeStrategy&&c.stageTargetAt&&c.pitchBoundaryChecked!==c.stageTargetAt&&c.pitchBoundaryPendingAt!==c.stageTargetAt&&now>=pitchWarningAt(Date.parse(c.stageTargetAt),s.stageDeadlineAt.getTime(),policy.pitchWarningSeconds)){await markPitchBoundaryPending(s.userId,s.id,s.rowVersion,key+":pending",c.stageTargetAt);return;}}
  if(s.currentStage==="verdict"){
   const e=readEndingState(s.contextState);
   if(e&&endingPolicy(s.configSnapshot)){
    if(e.phase==="reassessment"){const [a]=await db.select().from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,"final"))).orderBy(desc(assessments.revisionNo)).limit(1);const revised=!!e.challenge&&a?.revisionNo===e.challenge.baseRevision+1;if(revised||Date.parse(e.deadline)<=now){try{await finishChallengeRound(s.userId,s.id,s.rowVersion,key,revised);}catch{await endControlledSession(s.id,"verdict_deadline",undefined,undefined,job); }return;}}
    else if(Date.parse(e.deadline)<=now){if(e.phase==="conclusion"){try{await openVerdictDecision(s.userId,s.id,s.rowVersion,key,e.id,"bounded_fallback");}catch{await endControlledSession(s.id,"verdict_deadline",undefined,undefined,job);}return;}
    if(e.phase==="challenge"){try{await finishChallengeRound(s.userId,s.id,s.rowVersion,key,false);}catch{await endControlledSession(s.id,"verdict_deadline",undefined,undefined,job);}return;}
    await endControlledSession(s.id,(s.contextState as {verdictFinishPendingAt?:string}).verdictFinishPendingAt?"verdict_voice_finished":"verdict_deadline",undefined,undefined,job);return;}
    return;
   }
   if(s.stageDeadlineAt&&s.stageDeadlineAt.getTime()<=now){await endControlledSession(s.id,"verdict_deadline",undefined,undefined,job);return;}
  }
  if(s.processingState==="initial_assessment"){
   const capture=s.contextState as {pitchCapturePending?:boolean;pitchCaptureDeadlineAt?:string;pitchCandidate?:unknown};if(capture.pitchCapturePending&&capture.pitchCaptureDeadlineAt&&Date.parse(capture.pitchCaptureDeadlineAt)<=now){let observed;try{if(s.providerConnectionId)observed=await getNapsterReadClient().getSession(s.providerConnectionId);}catch{console.info("BALDBOSS_CAPTURE_PROVIDER_READ_UNAVAILABLE",{sessionId:s.id});}if(observed?.id===s.providerConnectionId&&observed.tags?.baldbossSession===s.id&&(observed.status==="closed"||observed.status==="failed")){await endControlledSession(s.id,"provider_closed_during_capture",undefined,undefined,job);return;}const recovered=recoverPitch({...pitchRecoveryBounds(s),candidate:capture.pitchCandidate,brief:s.initialBrief,providerTurns:observed?.id===s.providerConnectionId&&observed.tags?.baldbossSession===s.id?observed.conversation?.items:undefined,browserTurns:(s.contextState as {pitchObservations?:{text:string;receivedAt:number}[]}).pitchObservations});if(observed?.id===s.providerConnectionId&&observed.tags?.baldbossSession===s.id&&observed.status==="started"&&recovered&&s.processingDeadlineAt&&s.processingDeadlineAt.getTime()>Date.now()+1000){await freezePitch(s.userId,s.id,s.rowVersion,key,recovered.proposal,true,recovered);return;}await endControlledSession(s.id,"pitch_capture_timeout",undefined,undefined,job);return;}
   const [a]=await db.select().from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,"initial")));
   if(finalizedAssessmentCanAdvance(a)&&now<reserveAt)await enterImprovement(s.userId,s.id,s.rowVersion,key);
   else if(now>=reserveAt||(s.processingDeadlineAt?.getTime()??Infinity)<=now){console.info("BALDBOSS_ASSESSMENT_WATCHDOG",JSON.stringify({sessionId:s.id,phase:"initial",assessmentStatus:a?.status??null,processingDeadline:s.processingDeadlineAt?.toISOString()??null,activeDeadline:activeLimit(s).toISOString()}));await endControlledSession(s.id,(s.contextState as {pitchCapturePending?:boolean}).pitchCapturePending?"pitch_capture_timeout":"initial_assessment_incomplete",undefined,undefined,job);return;}
  }else if(s.processingState==="final_assessment"){
   let [a]=await db.select().from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,"final")));let version=s.rowVersion;
   if(!a?.finalizedAt&&(s.contextState as {pendingFinalAssessment?:unknown}).pendingFinalAssessment&&s.processingDeadlineAt&&s.processingDeadlineAt.getTime()<=now){await persistAssessment(s.userId,s.id,s.rowVersion,null,undefined,true);const [fresh]=await db.select().from(sessions).where(eq(sessions.id,s.id));version=fresh.rowVersion;[a]=await db.select().from(assessments).where(and(eq(assessments.sessionId,s.id),eq(assessments.phase,"final")));}
   if(a?.finalizedAt&&(a.status==="complete"||a.status==="partial")){if(!endingPolicy(s.configSnapshot))await finalizeReport(s.userId,s.id);await enterVerdict(s.userId,s.id,version,key);}
   else if((s.processingDeadlineAt?.getTime()??Infinity)<=now){console.info("BALDBOSS_ASSESSMENT_WATCHDOG",JSON.stringify({sessionId:s.id,phase:"final",assessmentStatus:a?.status??null,processingDeadline:s.processingDeadlineAt?.toISOString()??null,activeDeadline:activeLimit(s).toISOString()}));await endControlledSession(s.id,"final_assessment_incomplete",undefined,undefined,job);return;}
  }else if(s.processingState==="idle"&&s.currentStage==="pitch"&&s.stageDeadlineAt&&s.stageDeadlineAt.getTime()<=now){
   if(now>=reserveAt||!s.providerConnectionId){await endControlledSession(s.id,"pitch_deadline_no_reserve",undefined,undefined,job);return;}
   const context=s.contextState as {pitchCandidate?:unknown;extensionDecision?:unknown};
   // Never copy private transcript turns into a shareable proposal/report. Use a structured candidate captured before the boundary, or the user brief.
   const proposal=proposalSchema.safeParse(context.pitchCandidate??{summary:s.initialBrief??"",fields:{}});
   if(needsPitchCapture(proposal.success,!!context.extensionDecision,s.budgetPool==="public"||(s.configSnapshot as {supervisedMode?:unknown}).supervisedMode==="evaluation")){await beginPitchCapture(s.userId,s.id,s.rowVersion,key,extension?"extension_decision_timeout":"protected_deadline",extension?.id);return;}
   const observed=await getNapsterReadClient().getSession(s.providerConnectionId);
   if(observed.status!=="started"||observed.tags?.baldbossSession!==s.id||!observed.startedAt)throw Error("Pitch history binding unresolved");
   if(!proposal.success)throw Error("Proposal unavailable");await freezePitch(s.userId,s.id,s.rowVersion,key,proposal.data);
  }else if(s.processingState==="idle"&&s.currentStage==="improvement"&&((s.stageDeadlineAt?.getTime()??Infinity)<=now||now>=reserveAt)){
   await freezeRevision(s.userId,s.id,s.rowVersion,key);
  }
 }
 // Each committed stage change schedules its own boundary. No recurring watchdog loop.
}
