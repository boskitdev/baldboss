"use client";
import type { NapsterCompanionApiInstance } from "@touchcastllc/napster-companion-api";
import {createInterruptControl,type InterruptState} from "@/modules/sessions/interrupt-control";
import {contextDelivery} from "@/modules/sessions/command-policy";
import {createSpeechCoordinator} from "@/modules/sessions/speech-coordinator";
import { connectionSchema } from "./contracts";
import { createScopedEventSink,withTemporaryMicMute,voiceEnvelopeKind,voiceMetadataKind,type VoiceEvent } from "./events";
export type BrowserSessionStatus="entry"|"loading"|"permissionPending"|"permissionDismissed"|"permissionBlocked"|"readyAudio"|"readyVideo"|"failed"|"disconnected"|"ended";
type Options={generationId:string;mountContainer:HTMLElement;getToken:()=>Promise<{token:string;connection:{id:string}}>;onConnectionId:(id:string)=>void;onInitialized?:()=>void;onAvatarReady?:(ready:boolean)=>void;onEvent:(event:VoiceEvent)=>void;onDiagnostic?:(kind:string)=>void;onStatus:(status:BrowserSessionStatus)=>void;onInterrupt?:(state:InterruptState)=>void};
// No admission route exists in Foundation/P0. The caller must supply a server-authorized, single-use token getter.
export function createNapsterBrowserAdapter(options:Options){
 let instance:NapsterCompanionApiInstance|null=null,active=true,started=false,ready=false,tokenUsed=false,continuation=1000,conversationCancellation=false,resumeCancelAt=0,overlapRequested=false;
 const speech=createSpeechCoordinator(),interruption=createInterruptControl();let reported:InterruptState="idle";function reportInterrupt(){const next=interruption.state();if(next===reported)return;reported=next;if(next==="confirmed")speech.cancelPlayback();options.onDiagnostic?.("user_interrupt_"+next);options.onInterrupt?.(next);}
 const sink=createScopedEventSink(options.generationId,event=>{if(event.type==="connection"){if(event.state==="failed"){ready=false;options.onStatus("failed");}}const resumed=event.type==="speech"&&event.speaker==="user"&&event.state==="started"&&conversationCancellation&&speech.responsePending()&&!/^(processing:|extension:)/.test(speech.operation()?.scope??"");if(resumed&&instance&&ready&&Date.now()-resumeCancelAt>1000){resumeCancelAt=Date.now();try{instance.stopAvatarTalking();options.onDiagnostic?.("continuation_cancel_requested");}catch{options.onDiagnostic?.("continuation_cancel_failed");}}speech.observe(event);options.onEvent(event);interruption.observe(event);reportInterrupt();});
 function status(value:BrowserSessionStatus){if(active){ready=value==="readyAudio"||value==="readyVideo";options.onStatus(value);}}
 function current(){if(!active||!ready||!instance)throw Error("Provider session not ready");return instance;}
 return {
 async connect(){
  if(started||!active)throw Error("Connection already attempted");started=true;
  const {NapsterCompanionApiSdk}=await import("@touchcastllc/napster-companion-api");
  if(!active)return;
  try{
   const result=await NapsterCompanionApiSdk.init(async()=>{
    if(!active||tokenUsed)throw Error("No repeated provider connection admission");tokenUsed=true;
    const grant=connectionSchema.parse(await options.getToken());if(!active)throw Error("Connection canceled");options.onConnectionId(grant.connection.id);return grant.token;
   },{
    layout:{type:"inline",mountContainer:options.mountContainer},
    style:{view:"rectangle",accentColor:"#facc15",className:"baldboss-sdk-root"},
    features:{loadingIndicator:{enabled:false},inactiveTimeout:{enabled:false},controls:{enabled:false},faceTracking:{enabled:false},screenShare:{enabled:false},pictureInPicture:{enabled:false}},
    onSessionStatusChange:status,
    onAvatarReady:yes=>{if(active)options.onAvatarReady?.(yes!==false);},
    onInactivityStatusChange:isInactive=>{if(active)options.onDiagnostic?.(isInactive?"sdk_inactive":"sdk_active");},
    onData:raw=>{if(active){options.onDiagnostic?.(voiceEnvelopeKind(raw));const meta=voiceMetadataKind(raw);if(meta)options.onDiagnostic?.(meta);sink.accept(options.generationId,raw);}},
    onError:()=>{if(active)options.onDiagnostic?.("sdk_error");status("failed");},
    onDestroy:()=>{if(active)options.onDiagnostic?.("sdk_destroy");ready=false;status("disconnected");},
   });
   if(!active){result.destroy();return;}instance=result;options.onInitialized?.();
  }catch{if(active){options.onDiagnostic?.("sdk_init_failed");status("failed");}throw Error("Napster connection failed");}
 },
 setContinuation(ms:number){continuation=ms;speech.setContinuation(ms);},
 setConversationCancellation(enabled:boolean){conversationCancellation=enabled&&continuation>1000;},
 responseBusy(){return !speech.canTrigger(Date.now(),1000);},
 speechActivity(){return speech.activity();},
 responseOperation(){return speech.operation();},
 mediaState(){const raw=instance&&active&&ready?{muted:instance.isMicMuted,audioMuted:instance.isAudioMuted,userTalking:instance.isUserTalking,bossTalking:instance.isAvatarSpeaking}:null;if(raw&&conversationCancellation&&raw.userTalking&&raw.bossTalking&&!overlapRequested&&!/^(processing:|extension:)/.test(speech.operation()?.scope??"")&&Date.now()-resumeCancelAt>350){overlapRequested=true;resumeCancelAt=Date.now();try{instance?.stopAvatarTalking();options.onDiagnostic?.("continuation_overlap_cancel_requested");}catch{options.onDiagnostic?.("continuation_cancel_failed");}}if(!raw?.userTalking||!raw?.bossTalking)overlapRequested=false;const m=speech.sample(raw);interruption.sample(raw?.bossTalking??null);reportInterrupt();return m;},
 responseSuppressed(){return interruption.suppressed();},
 unmuteOutput(){current().unmuteAudio();},
 mute(){current().muteMic();},unmute(){current().unmuteMic();},
 interrupt(){const sdk=current();if(!interruption.begin(sdk.isAvatarSpeaking,speech.activeTalkId()))return false;reportInterrupt();try{sdk.stopAvatarTalking();}catch{interruption.fail();reportInterrupt();}return true;},
 async duringAssessment<T>(work:()=>Promise<T>){const mic=current();return withTemporaryMicMute(mic,work,()=>active&&instance===mic&&ready);},
 async sendUserText(text:string){if(!text.trim()||text.length>16000)throw Error("Invalid message");const {DataChannelMessageType}=await import("@touchcastllc/napster-companion-api");const sdk=current();if(sdk.isAvatarSpeaking||sdk.isUserTalking||!speech.beginCommand(Date.now(),"user-text"))throw Error("Conversation turn in progress");try{sdk.sendCommand({type:DataChannelMessageType.SEND_MESSAGE,data:{text,role:"user",trigger_response:true,delay:false}});}catch(e){speech.commandFailed();throw e;}},
 // Application state only; provider context is not an authorization boundary.
 async sendAppContext(text:string,triggerResponse=false,delay=!triggerResponse,stillCurrent:()=>boolean=()=>true,scope="application"){if(!text.trim()||text.length>16000)throw Error("Invalid context");const requestEpoch=interruption.epoch(),userEpoch=speech.userEpoch();const {DataChannelMessageType}=await import("@touchcastllc/napster-companion-api");if(triggerResponse&&(userEpoch!==speech.userEpoch()||!interruption.allowResponse(scope,requestEpoch)))throw Error("Response superseded by manual interruption");if(!stillCurrent())throw Error("Stale application instruction");const sdk=current();const busy=sdk.isAvatarSpeaking||sdk.isUserTalking||!speech.canTrigger(Date.now(),0);const delivery=contextDelivery(triggerResponse,delay,busy);if(!delivery||triggerResponse&&!speech.beginCommand(Date.now(),scope)){options.onDiagnostic?.("context_dispatch_deferred");throw Error("Conversation turn in progress");}try{sdk.sendCommand({type:DataChannelMessageType.SEND_MESSAGE,data:{text,role:"system",trigger_response:triggerResponse,delay:delivery.delay}});options.onDiagnostic?.(triggerResponse?"response_command_dispatched":"silent_context_dispatched");if(triggerResponse)options.onDiagnostic?.("response_scope_"+(/^(opening|extension|stage|processing|research):/.exec(scope)?.[1]??"application"));}catch(e){if(triggerResponse)speech.commandFailed();throw e;}},
 destroy(){if(!active)return;active=false;ready=false;sink.close();speech.close();const previous=instance;instance=null;previous?.destroy();options.onStatus("ended");}
 };
}
