// One connection-scoped control state. SDK getters are the only source of actual microphone state.
export type MicPort={mediaState:()=>{muted:boolean}|null;mute:()=>void;unmute:()=>void};
export function createMicOwnership(observe:(kind:string)=>void){
 let intent:boolean|null=null,system=false,actual:boolean|null=null,attempts=0,lastCommandAt=0,reportedFailure=false;
 function issue(port:MicPort,target:boolean,now:number){
  attempts++;lastCommandAt=now;
  try{target?port.mute():port.unmute();}catch{observe("mic_command_failed");}
 }
 return {
  reconcile(port:MicPort,scoring:boolean,now=Date.now()){
   const m=port.mediaState();if(!m)return null;
   if(m.muted!==actual){actual=m.muted;observe(actual?"sdk_mute_observed":"sdk_unmute_observed");}
   if(intent===null)intent=actual;
   if(scoring!==system){system=scoring;attempts=0;reportedFailure=false;observe(system?"system_mute_requested_scoring":"system_mute_released");}
   const target=system||intent;
   // Retry a temporarily ineffective command once; do not continuously fight the SDK.
   if(actual!==target&&attempts<2&&(attempts===0||now-lastCommandAt>=750))issue(port,target,now);
   if(actual===target){attempts=0;reportedFailure=false;}else if(attempts>=2&&now-lastCommandAt>=750&&!reportedFailure){reportedFailure=true;observe("mic_command_failed");}
   return actual;
  },
  toggle(port:MicPort,now=Date.now()){
   const m=port.mediaState();if(system||!m)return;
   intent=!m.muted;attempts=0;reportedFailure=false;observe(intent?"user_mute_requested":"user_unmute_requested");issue(port,intent,now);
  },
  state(){return {intent,system,actual};}
 };
}
export type OpeningState="pending"|"requested"|"dispatched"|"speech_observed"|"completed"|"superseded"|"failed"|"natural_response";
export function createOpeningOperation(observe:(kind:string)=>void){
 let state:OpeningState="pending",attempted=false,userSpoke=false,dispatchedAt=0,sawPlayback=false,playbackAt=0,recognizedBoss=false;
 const current=():OpeningState=>state;
 function set(next:OpeningState){if(state===next)return;state=next;observe("opening_"+next);}
 return {
  state:()=>state,
  async request(send:()=>Promise<void>,canSpeak:()=>boolean){
   if(attempted||state!=="pending"||!canSpeak())return;
   attempted=true;set("requested");try{await send();if(current()==="requested"){dispatchedAt=Date.now();set("dispatched");}}catch{if(current()==="requested")set("failed");}
  },
  check(now=Date.now()){if(state==="dispatched"&&now-dispatchedAt>=8000)set("failed");},
  bossSpeech(started:boolean,canceled=false,now=Date.now()){if(started){sawPlayback=true;playbackAt=playbackAt||now;}if(started&&userSpoke&&(state==="pending"||state==="failed"||state==="requested"||state==="dispatched")){set("natural_response");return;}if(started&&["pending","requested","dispatched","failed"].includes(state))set("speech_observed");else if(!started&&(state==="speech_observed"||state==="natural_response")){if(canceled)set("failed");}},
  bossTranscript(text:string){if(text.trim())recognizedBoss=true;},
  sample(media:{bossTalking:boolean;userTalking:boolean}|null,now=Date.now(),playbackInferred=false){if(!media)return;if(media.bossTalking){this.bossSpeech(true,false,now);return;}if(sawPlayback&&recognizedBoss&&playbackInferred&&!media.userTalking&&["speech_observed","natural_response"].includes(state))set(state==="natural_response"?"superseded":"completed");},
  recoverBidirectional(deadline:number,now=Date.now(),playbackPending=true){if(!playbackPending&&userSpoke&&recognizedBoss&&sawPlayback&&now-playbackAt>=1500&&deadline-now<=8000&&deadline-now>2000&&["speech_observed","natural_response","failed"].includes(state))set("superseded");},
  userPitch(text:string){if(text.trim())userSpoke=true;if(["pending","requested","dispatched","speech_observed","failed","natural_response"].includes(state)&&isSubstantivePitch(text))set("superseded");}
 };
}
// Greetings are not substantive evidence. This only controls opening suppression / context inclusion,
// not acceptance of a proposal or classification of its quality.
export function isNonProposalDialogue(text:string){const t=text.trim().toLowerCase().replace(/[’‘]/g,"'").replace(/[.!…]+$/g,"");if(!t||/\?$/.test(t))return true;const parts=t.split(/[.!]+\s*/);if(parts.length>1)return parts.every(isNonProposalDialogue);return /^(?:(?:hi|hey|hello|good morning|good afternoon|good evening|um|uh|hmm|maybe|yes|no|okay|ok)(?:[ ,]+(?:boss|there|um|uh|maybe|okay|ok|thanks))*|(?:i(?:'m| am) )?ready(?: to (?:start|begin|pitch|introduce(?: my (?:product|idea|business|project))?))?|(?:i (?:want|would like|am going|plan) to|let me|i(?:'ll| will)) (?:introduce|present|pitch|explain|talk about) (?:my|the|our) (?:product|idea|business|project)(?: now)?|(?:can|may|should) i (?:start|begin|pitch|introduce my product)|(?:thank you|thanks)(?: boss)?)$/.test(t);}
// Conservative lexical exclusions, not semantic inference. Preserve short concrete facts.
export function isAmbiguousPitch(text:string){const t=text.trim().replace(/[’‘]/g,"'").replace(/^(?:(?:all right|alright|okay|ok|so|well)[, ]+)+/i,"");return /^(?:i\s+(?:wanna|want\s+to|would\s+like\s+to|am\s+going\s+to|plan\s+to)|let\s+me|i(?:'ll|\s+will))\s+(?:introduce|present|pitch|explain|talk\s+about)\b/i.test(t)&&!/(?:\b(?:which|that|for|helps?|serves?|solves?)\b|[:;])/i.test(t);}
export function isAbsenceOfProposal(text:string){return /^(?:(?:the\s+)?(?:user|founder|speaker)\s+(?:has\s+)?(?:not\s+(?:provided|described|specified)|did\s+not\s+(?:provide|describe|specify)|only\s+mentioned)|no\s+(?:(?:concrete|substantive|specific|actual|meaningful)\s+)*(?:proposal|product|business|idea|details|information|facts)\b|(?:proposal|product|business|idea)\s+(?:is\s+)?(?:not\s+(?:provided|described|specified)|unavailable|unknown)|(?:not\s+(?:provided|specified|available)|unknown|n\/a|none|insufficient\s+(?:information|evidence))\s*[.!…]*$)/i.test(text.trim());}
export function isSubstantivePitch(text:string){const t=text.trim();if(isNonProposalDialogue(t)||isAmbiguousPitch(t)||isAbsenceOfProposal(t)||/^(?:i|we)\s+(?:have|got|have\s+got)\s+(?:a|an|some)\s+(?:proposal|idea|product|business|project)[.!…]*$/i.test(t))return false;const words=t.replace(/[.,!?…]/g,"").split(/\s+/);return words.length>=3||words.length>=2&&/(?:\d|\b(?:customers?|users?|buyers?|retailers?|students?|subscription|pricing|revenue|cost|app|software|service|platform|prototype|monthly|weekly|daily)\b)/i.test(t);}
export function operationPhase(processing:string,capture:boolean){return processing==="initial_assessment"&&capture?"pitch_capture":processing==="initial_assessment"||processing==="final_assessment"?processing:null;}
export function isScoring(processing:string,capture:boolean){return operationPhase(processing,capture)!==null&&!capture;}
export function createPhaseDispatch(){
 const states=new Map<string,{attempts:number;pending:boolean;sentAt:number}>();let currentKey="";
 return {supersede(key:string){currentKey=key;},async run(key:string,now:number,deadline:number,retryAfterMs:number,send:()=>Promise<void>){
  if(currentKey&&key!==currentKey)return false;
  const op=states.get(key)??{attempts:0,pending:false,sentAt:0};states.set(key,op);
  if(op.pending||op.attempts>=2||now+2000>=deadline||op.attempts&&now-op.sentAt<retryAfterMs)return false;
  op.pending=true;op.attempts++;op.sentAt=now;
  try{await send();return true;}finally{op.pending=false;}
 }};
}

// SDK getters are observations, not proof of recognition. Give an in-flight turn
// a bounded chance to complete without extending the server's processing deadline.
export function conversationalBoundary(media:{userTalking:boolean;bossTalking:boolean}|null,elapsedMs:number,remainingMs:number){
 if(remainingMs<=2000)return "expired" as const;
 if(media&&!media.userTalking&&!media.bossTalking)return "ready" as const;
 const wait=media?.userTalking?3000:media?.bossTalking?2000:1200;
 return elapsedMs<wait&&remainingMs>wait+2000?"wait" as const:"bounded_fallback" as const;
}

export function decisionActionKey(action:string,decisionId:string){return action+":"+decisionId;}
// Operational silence threshold, not a new administrator setting.
export function inactivityReady(v:{now:number;lastActivity:number;deadline:number;media:{muted:boolean;audioMuted:boolean;userTalking:boolean;bossTalking:boolean}|null;pendingFinal:boolean;busy:boolean}){
 return !!v.media&&!v.media.muted&&!v.media.audioMuted&&!v.media.userTalking&&!v.media.bossTalking&&!v.pendingFinal&&!v.busy&&v.lastActivity>0&&v.now-v.lastActivity>=10000&&v.deadline-v.now>=5000;
}

// Reserve the existing warning/continuation interval for mandatory boundary work.
export function optionalResponseWindow(v:{now:number;stage:string;target:number;warningSeconds:number;boundaryPending:boolean;continuation:number}){return !v.boundaryPending&&Number.isFinite(v.target)&&v.target-v.now>Math.max(10000,v.continuation+5000,v.stage==="pitch"?v.warningSeconds*1000+v.continuation+2000:0);}
// Incident-specific conservative ASR ambiguity marker; never silently replace the heard word.
export function isConsequentialPitchAmbiguity(text:string){return /\b(?:food|meal|dish|cooking)\b/i.test(text)&&/\b(?:proceed|process)\s+(?:a\s+|the\s+)?(?:receipt|recipe)\b/i.test(text)&&!/\b(?:payment receipt|cooking recipe|expense receipt)\b/i.test(text);}
export function unresolvedPitchRecognition(turns:readonly string[]){let unresolved:string|undefined;for(const t of turns){if(isConsequentialPitchAmbiguity(t))unresolved=t;else if(unresolved&&/\b(?:i mean|i meant|not a|not the|rather than|instead of|it is a|it's a)\b[^.!?]*\b(?:receipt|recipe)\b/i.test(t))unresolved=undefined;}return unresolved;}
export function preservePitchRecognition(text:string){return "Unconfirmed recognition (meaning not established): "+text;}
