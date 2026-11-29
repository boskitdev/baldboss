"use server";
import {assertStagingRequest} from "@/modules/sessions/execution-request.server";
import {stagingDeployment} from "@/modules/sessions/execution-policy";
import {requireUser,requireSessionOwner} from "@/common/server/auth";
import {reserveControlledSession} from "@/modules/sessions/admission.server";
import {prepareControlledConnection,issueControlledConnection,confirmControlledReady,endControlledSession,recoverClosedHistory} from "@/modules/sessions/connection.server";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
import {readEndingState} from "@/modules/sessions/ending-state";
import {resolveUserChange,openVerdictDecision,acceptVerdictChallenge,undoDraftChange,freezePitch,freezeRevision,extendPitch,beginPitchCapture,offerPitchExtension,acknowledgePitchWarning} from "@/modules/sessions/lifecycle.server";
import {z} from "zod";
import {after} from "next/server";
import {reconcileSchedulerOperations} from "@/integrations/scheduler/accounting.server";
export async function startControlledMeeting(input:unknown){const u=await requireUser();try{await assertStagingRequest();const started=Date.now();const s=await reserveControlledSession(u.id,input);console.info("BALDBOSS_STARTUP_TIMING",JSON.stringify({sessionId:s.id,step:"admission",ms:Date.now()-started}));await prepareControlledConnection(u.id,s.id);return {id:s.id};}catch{return {error:"Controlled live admission unavailable. No connection has been opened."};}}
export async function obtainMeetingGrant(id:string){const u=await requireUser();await assertStagingRequest();return issueControlledConnection(u.id,z.uuid().parse(id));}
export async function confirmMeeting(id:string,connectionId:string,readiness:{avatarReady:boolean;mediaReady:boolean;contextReady:boolean;sdkInitialized:boolean;micUnmuted:boolean;outputUnmuted:boolean;openingObserved:"completed"|"superseded"|"integration"}){z.object({avatarReady:z.literal(true),mediaReady:z.literal(true),contextReady:z.literal(true),sdkInitialized:z.literal(true),micUnmuted:z.literal(true),outputUnmuted:z.literal(true),openingObserved:z.enum(["completed","superseded","integration"])}).strict().parse(readiness);const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));if(readiness.openingObserved==="integration"&&(s.configSnapshot as {supervisedMode?:string}).supervisedMode!=="smoke")throw Error("Opening observation required");await confirmControlledReady(u.id,z.uuid().parse(id),z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).parse(connectionId),readiness.openingObserved);}
export async function endMeeting(id:string){const u=await requireUser();try{const result=await endControlledSession(z.uuid().parse(id),"user_requested",u.id);if(stagingDeployment())after(async()=>{if(result.resolved)try{await recoverClosedHistory(u.id,z.uuid().parse(id));}catch{console.warn("Deferred final history recovery unavailable");}try{await reconcileSchedulerOperations();}catch{console.warn("Deferred scheduler reconciliation unavailable");}});return result;}catch{return {resolved:false};}}
export async function decideContribution(id:string,version:number,key:string,contribution:string,decision:"accepted"|"rejected"){const u=await requireUser();await assertStagingRequest();await resolveUserChange(u.id,z.uuid().parse(id),version,key,contribution,decision);}

export async function undoMeetingDraft(id:string,contribution:string,key:string){const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));await undoDraftChange(u.id,s.id,s.rowVersion,key,contribution);}
export async function submitPitch(id:string,version:number,key:string,summary:string,fields:unknown){const u=await requireUser();await assertStagingRequest();await freezePitch(u.id,z.uuid().parse(id),version,key,{summary,fields});}
export async function submitRevision(id:string,version:number,key:string){const u=await requireUser();await assertStagingRequest();await freezeRevision(u.id,z.uuid().parse(id),version,key);}
export async function offerPitchDecision(id:string,version:number,key:string){const u=await requireUser();await assertStagingRequest();const s=await offerPitchExtension(u.id,z.uuid().parse(id),version,key);return (s.contextState as {extensionDecision?:unknown}).extensionDecision??null;}
export async function requestPitchExtension(id:string,version:number,key:string,decisionId?:string){const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));if(decisionId){const d=(s.contextState as {extensionDecision?:{id?:string}}).extensionDecision;if(d?.id!==decisionId)throw Error("Stale decision");version=s.rowVersion;}await extendPitch(u.id,s.id,version,key,decisionId);}

export async function recoverMeetingHistory(id:string){const u=await requireUser();await assertStagingRequest();return recoverClosedHistory(u.id,z.uuid().parse(id));}

// Browser observations only, not authorization or financial evidence. No raw messages are accepted.
export async function reportMeetingDiagnostic(id:string,connectionId:string,input:unknown){
 await assertStagingRequest();
 const s=await requireSessionOwner(z.uuid().parse(id));
 if(s.budgetPool!=="reserve"||s.providerConnectionId!==z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).parse(connectionId))throw Error("Diagnostic binding mismatch");
 const payload=z.object({marks:z.partialRecord(z.enum(["connect","bound","initialized","videoReady","avatarReady","mediaReady","profileReady","contextDispatched","serverConfirmed","openingDispatched","firstUserSpeech","firstUserTranscript","firstBossSpeech","firstBossTranscript","endRequested","disconnect","opening_pending","opening_requested","opening_dispatched","opening_speech_observed","opening_completed","opening_superseded","opening_failed","opening_natural_response","user_mute_requested","user_unmute_requested","system_mute_requested_scoring","system_mute_released","sdk_mute_observed","sdk_unmute_observed","mic_command_failed"]),z.number().int().positive().max(9999999999999)).optional(),kinds:z.array(z.object({kind:z.string().regex(/^[A-Za-z0-9_:-]{1,110}$/),count:z.number().int().min(1).max(100000)}).strict()).max(60)}).strict().parse(input);
 console.info("BALDBOSS_BROWSER_DIAGNOSTIC",JSON.stringify({sessionId:id,source:"browser_observation",...payload}));
}

export async function finishSpokenPitch(id:string,version:number,key:string,decisionId?:string){const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));if(decisionId){const d=(s.contextState as {extensionDecision?:{id?:string;state?:string}}).extensionDecision;if(d?.id!==decisionId||d.state!=="awaiting")throw Error("Stale decision");version=s.rowVersion;}await beginPitchCapture(u.id,s.id,version,key);}
export async function meetingForegroundState(id:string){await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));const limit=s.status==="pending"?((s.contextState as {meetingTiming?:{setupDeadlineAt?:string}}).meetingTiming?.setupDeadlineAt??s.expiresAt.toISOString()):((s.contextState as {meetingTiming?:{activeDeadlineAt?:string}}).meetingTiming?.activeDeadlineAt??s.expiresAt.toISOString());return {valid:["pending","active"].includes(s.status)&&Date.parse(limit)>Date.now()&&!s.reconciledAt,status:s.status};}

export async function reconcileInterruptedMeeting(id:string,connectionId:string){await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));if(s.budgetPool!=="reserve"||s.providerConnectionId!==connectionId||!["pending","active","disconnected","ending"].includes(s.status))return {resolved:!!s.reconciledAt};const result=await endControlledSession(s.id,"sdk_destroyed",s.userId);return result;}

export async function confirmPitchWarning(id:string,decisionId:string,observation:"matched_caption"|"adjacent_speech"|"bounded_fallback"){const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));const d=z.string().min(1).max(100).parse(decisionId);const o=z.enum(["matched_caption","adjacent_speech","bounded_fallback"]).parse(observation);const current=(s.contextState as {extensionDecision?:import("@/modules/sessions/compact-policy").ExtensionDecision}).extensionDecision;if(current?.id===d&&current.state==="awaiting")return {decision:current,rowVersion:s.rowVersion};const next=await acknowledgePitchWarning(u.id,s.id,s.rowVersion,"warning:"+d,d,o);return {decision:(next.contextState as {extensionDecision?:import("@/modules/sessions/compact-policy").ExtensionDecision}).extensionDecision??null,rowVersion:next.rowVersion};}

export async function observeVerdictConclusion(id:string,endingId:string,observation:"adjacent_speech"|"bounded_fallback"){
 const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id)),e=readEndingState(s.contextState);
 if(e?.id!==endingId||e.phase!=="conclusion")return;
 await openVerdictDecision(u.id,s.id,s.rowVersion,"conclusion:"+crypto.randomUUID(),endingId,z.enum(["adjacent_speech","bounded_fallback"]).parse(observation));
}
export async function challengeVerdict(id:string,endingId:string,key:string){
 const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));
 await acceptVerdictChallenge(u.id,s.id,s.rowVersion,key,endingId,{source:"owner",reason:"The owner chose to challenge the verdict. Ask which criterion or assumption they disagree with and why.",rubricItemIds:runtimeRubricSchema.parse((s.configSnapshot as {rubric:unknown}).rubric).items.map(i=>i.id)});
}

 // The browser may request earlier completion only within the already reserved
 // grace window. The server independently checks stage, target and row version.
 export async function completeConversationalTarget(id:string,version:number,key:string,target:string){const u=await requireUser();await assertStagingRequest();const s=await requireSessionOwner(z.uuid().parse(id));const ctx=s.contextState as {stageTargetAt?:string;extensionDecision?:unknown};if(s.status!=="active"||s.rowVersion!==version||s.processingState!=="idle"||ctx.extensionDecision||ctx.stageTargetAt!==target||Date.parse(target)>Date.now()||!s.stageDeadlineAt||s.stageDeadlineAt<=new Date())throw Error("Conversational target not ready");if(s.currentStage==="pitch")await beginPitchCapture(u.id,s.id,version,key);else if(s.currentStage==="improvement")await freezeRevision(u.id,s.id,version,key);else throw Error("Conversational target unavailable");}
