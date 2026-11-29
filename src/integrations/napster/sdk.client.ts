"use client";
import type { NapsterCompanionApiInstance } from "@touchcastllc/napster-companion-api";
import { connectionSchema } from "./contracts";
import { createScopedEventSink,withTemporaryMicMute,voiceEnvelopeKind,type VoiceEvent } from "./events";
export type BrowserSessionStatus="entry"|"loading"|"permissionPending"|"permissionDismissed"|"permissionBlocked"|"readyAudio"|"readyVideo"|"failed"|"disconnected"|"ended";
type Options={generationId:string;mountContainer:HTMLElement;getToken:()=>Promise<{token:string;connection:{id:string}}>;onConnectionId:(id:string)=>void;onInitialized?:()=>void;onAvatarReady?:(ready:boolean)=>void;onEvent:(event:VoiceEvent)=>void;onDiagnostic?:(kind:string)=>void;onStatus:(status:BrowserSessionStatus)=>void};
// No admission route exists in Foundation/P0. The caller must supply a server-authorized, single-use token getter.
export function createNapsterBrowserAdapter(options:Options){
 let instance:NapsterCompanionApiInstance|null=null,active=true,started=false,ready=false,tokenUsed=false;
 let commandAt=0,commandPending=false,lastBossEventAt=0,lastUserEventAt=0;
 const sink=createScopedEventSink(options.generationId,event=>{if(event.type==="connection"){if(event.state==="failed"){ready=false;options.onStatus("failed");}}if(event.type==="speech"){if(event.speaker==="boss"){lastBossEventAt=Date.now();if(event.state==="started"||event.state==="ended"||event.state==="canceled")commandPending=false;}else lastUserEventAt=Date.now();}options.onEvent(event);});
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
    style:{view:"rectangle",accentColor:"#facc15"},
    features:{inactiveTimeout:{enabled:false},controls:{enabled:false},faceTracking:{enabled:false},screenShare:{enabled:false},pictureInPicture:{enabled:false}},
    onSessionStatusChange:status,
    onAvatarReady:yes=>{if(active)options.onAvatarReady?.(yes!==false);},
    onInactivityStatusChange:isInactive=>{if(active)options.onDiagnostic?.(isInactive?"sdk_inactive":"sdk_active");},
    onData:raw=>{if(active){options.onDiagnostic?.(voiceEnvelopeKind(raw));sink.accept(options.generationId,raw);}},
    onError:()=>{if(active)options.onDiagnostic?.("sdk_error");status("failed");},
    onDestroy:()=>{if(active)options.onDiagnostic?.("sdk_destroy");ready=false;status("disconnected");},
   });
   if(!active){result.destroy();return;}instance=result;options.onInitialized?.();
  }catch{if(active){options.onDiagnostic?.("sdk_init_failed");status("failed");}throw Error("Napster connection failed");}
 },
 responseBusy(){return commandPending&&Date.now()-commandAt<8000||!!instance?.isAvatarSpeaking||!!instance?.isUserTalking;},
 mediaState(){return instance&&active&&ready?{muted:instance.isMicMuted,audioMuted:instance.isAudioMuted,userTalking:instance.isUserTalking,bossTalking:instance.isAvatarSpeaking}:null;},
 unmuteOutput(){current().unmuteAudio();},
 mute(){current().muteMic();},unmute(){current().unmuteMic();},
 interrupt(){options.onDiagnostic?.("user_interrupt_requested");current().stopAvatarTalking();},
 async duringAssessment<T>(work:()=>Promise<T>){const mic=current();return withTemporaryMicMute(mic,work,()=>active&&instance===mic&&ready);},
 async sendUserText(text:string){if(!text.trim()||text.length>16000)throw Error("Invalid message");const {DataChannelMessageType}=await import("@touchcastllc/napster-companion-api");current().sendCommand({type:DataChannelMessageType.SEND_MESSAGE,data:{text,role:"user",trigger_response:true}});},
 // Application state only; provider context is not an authorization boundary.
 async sendAppContext(text:string,triggerResponse=false,delay=!triggerResponse,stillCurrent:()=>boolean=()=>true){if(!text.trim()||text.length>16000)throw Error("Invalid context");const {DataChannelMessageType}=await import("@touchcastllc/napster-companion-api");if(!stillCurrent())throw Error("Stale application instruction");const sdk=current();if(triggerResponse&&(sdk.isAvatarSpeaking||sdk.isUserTalking||commandPending&&Date.now()-commandAt<8000))throw Error("Conversation turn in progress");if(triggerResponse){commandAt=Date.now();commandPending=true;}sdk.sendCommand({type:DataChannelMessageType.SEND_MESSAGE,data:{text,role:"system",trigger_response:triggerResponse,delay}});},
 destroy(){if(!active)return;active=false;ready=false;sink.close();const previous=instance;instance=null;previous?.destroy();options.onStatus("ended");}
 };
}
