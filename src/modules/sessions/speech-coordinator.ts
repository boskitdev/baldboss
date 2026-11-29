import type {VoiceEvent} from "@/integrations/napster/events";
export type MediaObservation={muted:boolean;audioMuted:boolean;userTalking:boolean;bossTalking:boolean};
export type SpeechActivity="unknown"|"idle"|"user"|"boss"|"both"|"preparing"|"interrupted"|"completed";
export function createSpeechCoordinator(){
 let continuation=1000,userEpoch=0,lastUserEnd:number|null=null,media:MediaObservation|null=null,userEventAt=0,bossEventAt=0,userEvent=false,bossEvent=false,preparing=false,talkId:string|undefined,terminal:"interrupted"|"completed"|null=null,commandAt:number|null=null,quietAt:number|null=null,generatedAt:number|null=null,generatedId:string|undefined,lastEndedId:string|undefined,lastEndedGeneratedId:string|undefined,operationSequence=0;
 let operation:{id:number;scope:string;state:"dispatched"|"adjacent_playback"|"ended"|"canceled"|"superseded";sentAt:number;talkId?:string}|null=null;
 const timeout=8000;
 function active(now:number){return {user:media?.userTalking===true||userEvent&&now-userEventAt<1200,boss:media?.bossTalking===true||bossEvent&&now-bossEventAt<1200,preparing:preparing&&now-bossEventAt<timeout||commandAt!==null&&now-commandAt<timeout||generatedAt!==null&&now-generatedAt<timeout};}
 return {
  observe(e:VoiceEvent,now=Date.now()){
   if(e.type==="transcript"&&e.speaker==="user"&&e.state==="completed"&&e.text.trim()){terminal=null;quietAt=null;lastUserEnd=now;return;}
   if(e.type==="transcript"&&e.speaker==="boss"&&e.text.trim()){
    const id=e.providerTalkId??e.providerItemId;
    if(media?.bossTalking||bossEvent){if(id)generatedId=id;return;}
    if(id&&(id===lastEndedId||id===lastEndedGeneratedId))return;
    if(!terminal||e.state==="partial"&&!!id&&id!==generatedId){if(generatedAt===null||id&&id!==generatedId)generatedAt=now;generatedId=id;quietAt=null;terminal=null;}
    return;
   }
   if(e.type!=="speech")return;
   if(e.speaker==="user"){if(e.state==="started"&&!userEvent)userEpoch++;userEvent=e.state==="started";userEventAt=now;if(userEvent){quietAt=null;terminal=null;lastUserEnd=null;}else lastUserEnd=now;return;}
   const id=e.providerTalkId??e.providerItemId;
   if(e.state==="preparing"||e.state==="started"){if(id&&id===lastEndedId)return;talkId=id??talkId;bossEventAt=now;preparing=e.state==="preparing";bossEvent=e.state==="started";terminal=null;commandAt=null;generatedAt=null;quietAt=null;if(operation?.state==="dispatched"&&e.state==="started")operation={...operation,state:"adjacent_playback",talkId:id};else if(operation?.state==="adjacent_playback"&&!operation.talkId&&id&&e.state==="started")operation={...operation,talkId:id};}
   else if(!id||!talkId||id===talkId){bossEventAt=now;bossEvent=false;preparing=false;terminal=e.state==="canceled"?"interrupted":"completed";lastEndedId=id??talkId;lastEndedGeneratedId=generatedId;commandAt=null;generatedAt=null;quietAt=null;if(operation?.state==="adjacent_playback"&&(!id||!operation.talkId||operation.talkId===id))operation={...operation,state:e.state==="canceled"?"canceled":"ended"};}
  },
  sample(next:MediaObservation|null,now=Date.now()){
   const previous=media;media=next;if(previous?.userTalking&&!next?.userTalking&&next)lastUserEnd=now;if(next?.userTalking){if(!previous?.userTalking&&!userEvent)userEpoch++;lastUserEnd=null;}
   if(next?.bossTalking){commandAt=null;generatedAt=null;preparing=false;terminal=null;if(!previous?.bossTalking&&operation?.state==="dispatched")operation={...operation,state:"adjacent_playback"};}if(next?.userTalking)terminal=null;
   if(previous?.bossTalking&&!next?.bossTalking&&next){terminal=terminal??"completed";bossEvent=false;quietAt=null;if(operation?.state==="adjacent_playback")operation={...operation,state:terminal==="interrupted"?"canceled":"ended"};}
   const a=active(now);if(!next||a.user||a.boss||a.preparing)quietAt=null;else if(quietAt===null)quietAt=now;
   return next?{...next,userTalking:a.user,bossTalking:a.boss}:null;
  },
  activity(now=Date.now()):SpeechActivity{if(!media)return "unknown";const a=active(now);return a.user&&a.boss?"both":a.user?"user":a.boss?"boss":a.preparing?"preparing":terminal??"idle";},
  userEpoch:()=>userEpoch,
  setContinuation(ms:number){continuation=ms;},
  continuationPending(now=Date.now()){return lastUserEnd!==null&&now-lastUserEnd<continuation;},
  canTrigger(now=Date.now(),quietMs=1000){const a=active(now);return !!media&&!a.user&&!a.boss&&!a.preparing&&quietAt!==null&&now-quietAt>=quietMs&&(!this.continuationPending(now)||continuation===1000);},
  beginCommand(now=Date.now(),scope="application"){if(!this.canTrigger(now,0))return false;if(operation&&(operation.state==="dispatched"||operation.state==="adjacent_playback"))operation={...operation,state:"superseded"};operation={id:++operationSequence,scope,state:"dispatched",sentAt:now};commandAt=now;quietAt=null;terminal=null;return true;},
  responsePending(now=Date.now()){const a=active(now);return a.preparing||a.boss;},
  activeTalkId:()=>talkId,
  cancelPlayback(now=Date.now()){terminal="interrupted";bossEvent=false;preparing=false;commandAt=null;generatedAt=null;lastEndedId=talkId;lastEndedGeneratedId=generatedId;quietAt=now;if(operation&&(operation.state==="dispatched"||operation.state==="adjacent_playback"))operation={...operation,state:"canceled"};},
  operation:()=>operation?{...operation}:null,
  commandFailed(){commandAt=null;if(operation?.state==="dispatched")operation={...operation,state:"canceled"};},
  close(){media=null;commandAt=null;generatedAt=null;if(operation)operation={...operation,state:"superseded"};preparing=false;userEvent=false;bossEvent=false;quietAt=null;},
 };
}

export function isProactiveOperation(op:{scope:string;state:string}|null|undefined){return !!op&&["dispatched","adjacent_playback"].includes(op.state)&&/^(opening|extension|stage|processing):/.test(op.scope);}
