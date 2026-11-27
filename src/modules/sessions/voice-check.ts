export const VOICE_CHECK_KEY="baldboss.voice-check.v1";
export const TEST_SENTENCE="Hello boss, I'm ready.";
export type VoiceState="not_verified"|"checking"|"speech_verified"|"signal_detected"|"device_changed"|"permission_denied"|"unavailable"|"recognition_failed";
export type Mic={deviceId:string;groupId:string;label:string;kind?:string};
export type MicIdentity={deviceId:string;deviceFingerprint:string;label:string;selection:string};
export type Verification=MicIdentity&{version:1;verifiedAt:number;verificationLevel:"speech"|"signal"};
export function normalizeSentence(text:string){return text.normalize("NFKC").toLowerCase().replace(/[‘’ʼ]/g,"'").replace(/\bi\s*['’]?\s*m\b/g,"i am").replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();}
export function matchesSentence(text:string){return /^(?:hello|hi|hey) boss i am ready$/.test(normalizeSentence(text));}
const physical=(d:Mic)=>!!d.deviceId&&!["default","communications"].includes(d.deviceId)&&!!d.label;
export function microphoneIdentity(devices:readonly Mic[],selection:string):MicIdentity|null{
 const inputs=devices.filter(d=>!d.kind||d.kind==="audioinput"),all=inputs.filter(physical);
 let d:Mic|undefined,alias:Mic|undefined;
 if(selection)d=all.find(x=>x.deviceId===selection);
 else{
  alias=inputs.find(x=>x.deviceId==="default");
  if(alias){if(!alias.label)return null;const label=alias.label.replace(/^default\s*[-:]\s*/i,"");const candidates=all.filter(x=>alias!.groupId&&x.groupId===alias!.groupId&&x.label===label);const byGroup=all.filter(x=>alias!.groupId&&x.groupId===alias!.groupId);const byLabel=all.filter(x=>x.label===label);d=candidates.length===1?candidates[0]:byGroup.length===1?byGroup[0]:byLabel.length===1?byLabel[0]:undefined;}
  else if(physical(inputs[0]??{deviceId:"",groupId:"",label:""}))d=inputs[0];
 }
 if(!d)return null;
 return {deviceId:d.deviceId,deviceFingerprint:JSON.stringify([d.deviceId,d.label,alias?.label??""]),label:d.label,selection};
}
export function readVerification(storage?:Pick<Storage,"getItem">|null):Verification|null{
 try{const x=JSON.parse(storage?.getItem(VOICE_CHECK_KEY)??"null");if(!x||x.version!==1||typeof x.deviceId!=="string"||!x.deviceId||typeof x.deviceFingerprint!=="string"||!x.deviceFingerprint||typeof x.label!=="string"||!x.label||typeof x.selection!=="string"||!Number.isFinite(x.verifiedAt)||x.verifiedAt<=0||!["speech","signal"].includes(x.verificationLevel)||x.verificationLevel==="speech"&&x.selection!=="")return null;return {version:1,deviceId:x.deviceId,deviceFingerprint:x.deviceFingerprint,label:x.label,selection:x.selection,verifiedAt:x.verifiedAt,verificationLevel:x.verificationLevel};}catch{return null;}
}
export function saveVerification(storage:Pick<Storage,"setItem"|"removeItem">|null,record:Verification|null){try{if(record)storage?.setItem(VOICE_CHECK_KEY,JSON.stringify(record));else storage?.removeItem(VOICE_CHECK_KEY);return !!storage;}catch{return false;}}
export function browserStorage(){try{return window.localStorage;}catch{return null;}}
export function verificationState(record:Verification|null,devices:readonly Mic[],selection:string,permission:string):VoiceState{
 if(permission==="denied")return "permission_denied";
 if(!record)return "not_verified";
 const actual=microphoneIdentity(devices,selection);
 if(permission==="prompt"||!actual||record.selection!==selection||actual.deviceId!==record.deviceId||actual.deviceFingerprint!==record.deviceFingerprint)return "device_changed";
 return record.verificationLevel==="speech"?"speech_verified":"signal_detected";
}
export type RecognitionResult={isFinal:boolean;length:number;[index:number]:{transcript:string;confidence:number}};
export type Recognition={lang:string;continuous:boolean;interimResults:boolean;maxAlternatives:number;onresult:((e:{resultIndex:number;results:ArrayLike<RecognitionResult>})=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;onstart:(()=>void)|null;start():void;abort():void;stop():void};
export type RecognitionConstructor=new()=>Recognition;
export function recognitionConstructor(w:unknown):RecognitionConstructor|null{const x=w as {SpeechRecognition?:unknown;webkitSpeechRecognition?:unknown};const ctor=typeof x?.SpeechRecognition==="function"?x.SpeechRecognition:x?.webkitSpeechRecognition;return typeof ctor==="function"?ctor as RecognitionConstructor:null;}
export type SpeechOutcome={kind:"matched"|"mismatch"|"cancelled"|"timeout"|"no-speech"|"permission"|"device"|"service"|"aborted"|"cleanup_pending";text:string};
// Never release the meeting lock on abort alone: wait for the native end event.
// If the browser never acknowledges cleanup, require navigation/reload instead.
export function recognizeOnce(Ctor:RecognitionConstructor,signal:AbortSignal,onProgress:(text:string,started:boolean)=>void,timeoutMs=12000,cleanupMs=2000):Promise<SpeechOutcome>{
 return new Promise(resolve=>{
  let r:Recognition;try{r=new Ctor();}catch{resolve({kind:"service",text:""});return;}
  let ended=false,stopping=false,started=false,text="",outcome:SpeechOutcome["kind"]="mismatch",cleanup:ReturnType<typeof setTimeout>|undefined;
  const release=(kind:SpeechOutcome["kind"])=>{if(ended)return;ended=true;clearTimeout(timer);clearTimeout(cleanup);signal.removeEventListener("abort",cancel);r.onresult=r.onerror=r.onend=r.onstart=null;resolve({kind,text});};
  const finish=(kind:SpeechOutcome["kind"])=>{if(ended||stopping)return;stopping=true;outcome=kind;clearTimeout(timer);cleanup=setTimeout(()=>release("cleanup_pending"),cleanupMs);try{r.abort();}catch{/* await native end or remain blocked */}};
  const cancel=()=>finish("cancelled"),timer=setTimeout(()=>finish("timeout"),timeoutMs);
  r.lang="en-US";r.continuous=false;r.interimResults=true;r.maxAlternatives=5;
  r.onstart=()=>{if(!ended&&!stopping){started=true;onProgress(text,true);}};
  r.onresult=e=>{if(ended||stopping)return;const results=Array.from(e.results);text=results.map(x=>x[0]?.transcript??"").join(" ").trim();onProgress(text,started);if(results.length&&results.every(x=>x.isFinal)){
    // Accept any complete final alternative, including low confidence. Bound combinations.
    let candidates=[""];for(const result of results){const alternatives=Array.from(result).slice(0,5).map(a=>a.transcript);candidates=candidates.flatMap(prefix=>alternatives.map(a=>(prefix+" "+a).trim())).slice(0,125);}
    const matched=candidates.find(matchesSentence);if(matched){text=matched;finish("matched");}else finish("mismatch");
   }};
  r.onerror=e=>{const kind=e.error==="not-allowed"?"permission":e.error==="audio-capture"?"device":e.error==="no-speech"?"no-speech":e.error==="aborted"?"aborted":"service";finish(kind);};
  r.onend=()=>release(stopping?outcome:text?"mismatch":"no-speech");
  if(signal.aborted){release("cancelled");return;}signal.addEventListener("abort",cancel,{once:true});
  try{r.start();}catch{release("service");}
 });
}
export function pause(ms:number,signal:AbortSignal){return new Promise<void>(resolve=>{if(signal.aborted){resolve();return;}const done=()=>{clearTimeout(timer);signal.removeEventListener("abort",done);resolve();};const timer=setTimeout(done,ms);signal.addEventListener("abort",done,{once:true});});}
export function captureError(error:unknown):"permission_denied"|"unavailable"{return error instanceof Error&&["NotAllowedError","SecurityError","PermissionDeniedError"].includes(error.name)?"permission_denied":"unavailable";}
export async function sampleMicrophone(media:MediaDevices,selection:string,signal:AbortSignal,onLevel:(level:number)=>void,createAudio:()=>AudioContext=()=>new AudioContext()){
 let stream:MediaStream|undefined,context:AudioContext|undefined,source:MediaStreamAudioSourceNode|undefined,analyser:AnalyserNode|undefined;
 let peak=0,identity:MicIdentity|null=null,label="Default microphone",devices:MediaDeviceInfo[]=[];
 try{
  stream=await media.getUserMedia({audio:selection?{deviceId:{exact:selection}}:true,video:false});
  if(signal.aborted)return {peak,identity,label,devices};
  const track=stream.getAudioTracks()[0];if(!track)throw Error("No audio input");
  label=track.label||label;devices=await media.enumerateDevices().catch(()=>[]);identity=microphoneIdentity(devices,selection);
  const actual=track.getSettings().deviceId;if(!actual||identity?.deviceId!==actual&&(actual!=="default"||!!selection))identity=null;
  if(signal.aborted)return {peak,identity,label,devices};
  try{context=createAudio();await Promise.race([context.resume(),pause(2000,signal)]);if(signal.aborted||context.state!=="running")return {peak,identity,label,devices};source=context.createMediaStreamSource(stream);analyser=context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);const values=new Float32Array(analyser.fftSize);
   for(let i=0;i<25&&!signal.aborted;i++){analyser.getFloatTimeDomainData(values);const rms=Math.sqrt(values.reduce((n,v)=>n+v*v,0)/values.length);peak=Math.max(peak,rms);onLevel(rms);await pause(80,signal);}
  }catch{/* absence of audio analysis is not a successful signal test */}
  return {peak,identity,label,devices};
 }finally{stream?.getTracks().forEach(t=>t.stop());try{source?.disconnect();}catch{}try{analyser?.disconnect();}catch{}try{await context?.close();}catch{}}
}
