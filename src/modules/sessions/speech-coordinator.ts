import type {VoiceEvent} from "@/integrations/napster/events";
export type MediaObservation={muted:boolean;audioMuted:boolean;userTalking:boolean;bossTalking:boolean};
export type SpeechActivity="unknown"|"idle"|"user"|"boss"|"both"|"preparing"|"interrupted"|"completed";
export function createSpeechCoordinator(){
 let media:MediaObservation|null=null,userEventAt=0,bossEventAt=0,userEvent=false,bossEvent=false,preparing=false,talkId:string|undefined,terminal:"interrupted"|"completed"|null=null,commandAt:number|null=null,quietAt:number|null=null;
 const timeout=8000;
 function active(now:number){return {user:media?.userTalking===true||userEvent&&now-userEventAt<1200,boss:media?.bossTalking===true||bossEvent&&now-bossEventAt<1200,preparing:preparing&&now-bossEventAt<timeout||commandAt!==null&&now-commandAt<timeout};}
 return {
  observe(e:VoiceEvent,now=Date.now()){
   if(e.type!=="speech")return;
   if(e.speaker==="user"){userEvent=e.state==="started";userEventAt=now;return;}
   const id=e.providerTalkId??e.providerItemId;
   if(e.state==="preparing"||e.state==="started"){talkId=id;bossEventAt=now;preparing=e.state==="preparing";bossEvent=e.state==="started";terminal=null;commandAt=null;quietAt=null;}
   else if(!id||!talkId||id===talkId){bossEventAt=now;bossEvent=false;preparing=false;terminal=e.state==="canceled"?"interrupted":"completed";commandAt=null;quietAt=null;}
  },
  sample(next:MediaObservation|null,now=Date.now()){
   const previous=media;media=next;
   if(next?.bossTalking){commandAt=null;preparing=false;terminal=null;}
   if(previous?.bossTalking&&!next?.bossTalking&&next){terminal=terminal??"completed";bossEvent=false;quietAt=null;}
   const a=active(now);if(!next||a.user||a.boss||a.preparing)quietAt=null;else if(quietAt===null)quietAt=now;
   return next?{...next,userTalking:a.user,bossTalking:a.boss}:null;
  },
  activity(now=Date.now()):SpeechActivity{if(!media)return "unknown";const a=active(now);return a.user&&a.boss?"both":a.user?"user":a.boss?"boss":a.preparing?"preparing":terminal??"idle";},
  canTrigger(now=Date.now(),quietMs=1000){const a=active(now);return !!media&&!a.user&&!a.boss&&!a.preparing&&quietAt!==null&&now-quietAt>=quietMs;},
  beginCommand(now=Date.now()){if(!this.canTrigger(now,0))return false;commandAt=now;quietAt=null;terminal=null;return true;},
  commandFailed(){commandAt=null;},
  close(){media=null;commandAt=null;preparing=false;userEvent=false;bossEvent=false;quietAt=null;},
 };
}
