"use client";
import {useEffect,useRef,useState,type MutableRefObject} from "react";
import {Mic} from "lucide-react";
import {Button} from "@/common/components/ui/button";
import {VOICE_CHECK_KEY,TEST_SENTENCE,browserStorage,readVerification,saveVerification,verificationState,microphoneIdentity,recognitionConstructor,recognizeOnce,sampleMicrophone,captureError,showSentence,type CheckPhase,type Verification,type VoiceState} from "../voice-check";
const headings:Record<VoiceState,string>={not_verified:"Microphone check",checking:"Microphone check",speech_verified:"Microphone verified",signal_detected:"Microphone signal detected",device_changed:"Microphone changed",permission_denied:"Microphone permission denied",unavailable:"Microphone unavailable",recognition_failed:"Speech check unsuccessful",continuity_pending:"Checking saved microphone",recheck_required:"Microphone recheck required"};
export function VoiceCheck({busyRef,onBusy,disabled}:{busyRef:MutableRefObject<boolean>;onBusy:(busy:boolean)=>void;disabled:boolean}){
 const [state,setState]=useState<VoiceState>("continuity_pending"),[selection,setSelection]=useState(""),[devices,setDevices]=useState<MediaDeviceInfo[]>([]),[label,setLabel]=useState("Default microphone"),[phase,setPhase]=useState<CheckPhase>("idle"),[heard,setHeard]=useState(""),[note,setNote]=useState(""),[level,setLevel]=useState(0),[running,setRunning]=useState(false),[releaseBlocked,setReleaseBlocked]=useState(false),[previous,setPrevious]=useState<Verification|null>(null);
 const record=useRef<Verification|null>(null),selected=useRef(""),attempt=useRef<AbortController|null>(null),alive=useRef(false),blocked=useRef(false),changed=useRef(false),revision=useRef(0);
 function forget(){record.current=null;setPrevious(null);saveVerification(browserStorage(),null);}
 useEffect(()=>{
  alive.current=true;record.current=readVerification(browserStorage());setTimeout(()=>{if(alive.current)setPrevious(record.current);},0);selected.current=record.current?.selection??"";
  let permission:PermissionStatus|undefined,disposed=false,permissionReady=false;
  async function refresh(){
   const seq=++revision.current;if(disposed||attempt.current||blocked.current)return;
   if(!permissionReady)return;
   try{const list=await navigator.mediaDevices?.enumerateDevices()??[];if(disposed||attempt.current||seq!==revision.current)return;
    setDevices(list);setSelection(selected.current);const identity=microphoneIdentity(list,selected.current);setLabel(identity?.label??record.current?.label??(selected.current?"Selected microphone unavailable":"Default microphone"));
    const state=verificationState(record.current,list,selected.current,permission?.state??"unknown");
    if(state==="device_changed"||state==="permission_denied"){forget();setHeard("");setNote(state==="device_changed"?"Please retest your microphone.":"Allow microphone access in browser settings, then retest.");}
    else if(state==="recheck_required")setNote("Previous check saved. Current device or permission cannot be confirmed yet. Retest if this persists.");
    else if(state==="speech_verified"||state==="signal_detected")setNote("Saved browser check restored. Napster audio delivery is checked separately.");
    setState(prev=>state!=="not_verified"?state:prev==="continuity_pending"||prev==="speech_verified"||prev==="signal_detected"||prev==="recheck_required"?"not_verified":prev);
   }catch{if(!disposed&&!attempt.current&&seq===revision.current){setState(record.current?"recheck_required":"not_verified");if(record.current)setNote("Saved check retained. Browser device information is temporarily unavailable.");}}
  }
  const update=()=>{if(disposed)return;if(permission?.state==="denied"||permission?.state==="prompt"){if(attempt.current){changed.current=true;attempt.current.abort();}if(permission.state==="denied"){forget();setState("permission_denied");}else setState("recheck_required");setNote("Microphone permission changed. Please retest.");}void refresh();};
  const deviceChange=()=>{if(attempt.current){changed.current=true;attempt.current.abort();setState("recheck_required");setNote("Microphone devices changed during the check. Please retest.");}void refresh();};
  const visible=()=>{if(document.visibilityState==="visible")void refresh();};
  const storageChanged=(e:StorageEvent)=>{if(e.key===VOICE_CHECK_KEY||e.key===null){record.current=readVerification(browserStorage());setPrevious(record.current);void refresh();}};
  const permissionTimer=setTimeout(()=>{if(!disposed){permissionReady=true;void refresh();}},2000);
  void (async()=>{try{permission=await navigator.permissions?.query({name:"microphone" as PermissionName});if(disposed)return;permission?.addEventListener("change",update);}catch{}finally{clearTimeout(permissionTimer);if(!disposed){permissionReady=true;void refresh();}}})();
  void refresh();navigator.mediaDevices?.addEventListener("devicechange",deviceChange);window.addEventListener("focus",refresh);window.addEventListener("pageshow",refresh);window.addEventListener("storage",storageChanged);document.addEventListener("visibilitychange",visible);
  return()=>{disposed=true;clearTimeout(permissionTimer);alive.current=false;attempt.current?.abort();permission?.removeEventListener("change",update);navigator.mediaDevices?.removeEventListener("devicechange",deviceChange);window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",refresh);window.removeEventListener("storage",storageChanged);document.removeEventListener("visibilitychange",visible);};
 },[]);
 function select(value:string){if(busyRef.current||disabled)return;selected.current=value;setSelection(value);forget();setLabel(microphoneIdentity(devices,value)?.label??"Default microphone");setState("device_changed");setNote("Please retest your microphone.");setHeard("");}
 async function start(){
  if(busyRef.current||disabled||blocked.current)return;
  const controller=new AbortController(),signal=controller.signal,input=selected.current;revision.current++;attempt.current=controller;changed.current=false;busyRef.current=true;onBusy(true);setRunning(true);setState("checking");setNote("");setHeard("");setPhase("requesting_permission");setLevel(0);
  let timedOut=false;let deadline:ReturnType<typeof setTimeout>|undefined=setTimeout(()=>{timedOut=true;controller.abort();if(alive.current)setPhase("stopping");},20000);let unsafe=false;
  try{
   if(!navigator.mediaDevices?.getUserMedia){setState("unavailable");setNote("Microphone capture is unavailable in this browser.");return;}
   const sample=await sampleMicrophone(navigator.mediaDevices,input,signal,v=>{if(alive.current&&!signal.aborted)setLevel(v);},undefined,()=>{if(alive.current&&!signal.aborted)setPhase("checking_signal");});
   clearTimeout(deadline);deadline=undefined;
   if(!alive.current||signal.aborted)return;
   setDevices(sample.devices);setLabel(sample.label);setLevel(0);
   const Ctor=recognitionConstructor(window);let verified:"speech"|"signal"|null=null,message="";
   if(!Ctor||input){if(sample.peak>=0.005){verified="signal";message=input?"Selected-device signal detected. Speech recognition and the live SDK use the browser-managed default input.":"Speech verification is unavailable in this browser.";}else message="No clear microphone signal measured. Check your input and retest.";}
   else{
    setPhase("starting_recognition");
    const result=await recognizeOnce(Ctor,signal,(text,started,phase)=>{if(alive.current&&!signal.aborted){setHeard(text);setPhase(phase??(started?"listening":"starting_recognition"));}});
    if(result.kind==="cleanup_pending"){unsafe=true;blocked.current=true;if(alive.current){setReleaseBlocked(true);setState("unavailable");setNote("The browser did not confirm microphone release. Reload this page before starting a meeting.");}return;}
    if(!alive.current||signal.aborted)return;
    if(result.kind==="matched"){verified="speech";message="Browser default-input speech recognized. Napster audio delivery is checked separately.";}
    else if((result.kind==="service"||result.kind==="startup-timeout")&&sample.peak>=0.005){verified="signal";message="Speech verification is unavailable in this browser right now. The microphone signal was detected.";}
    else{setState(result.kind==="permission"?"permission_denied":result.kind==="device"?"unavailable":"recognition_failed");setNote(result.kind==="permission"?"Allow microphone access, then retest.":result.kind==="device"?"No microphone available. Check your input.":result.kind==="startup-timeout"?"Browser did not confirm audio capture readiness. Retest or use a signal-only check.":result.kind==="timeout"?"Speech check timed out. Retest when ready.":result.kind==="no-speech"?"No speech detected. Try speaking again.":result.kind==="service"?"Speech recognition service unavailable. Check your connection and retest.":result.kind==="aborted"?"Speech recognition stopped. Retest when ready.":"We couldn't recognize the test sentence clearly. Try speaking again.");setHeard(result.text);return;}
   }
   if(!verified){setState("recognition_failed");setNote(message);return;}
   const list=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);if(!alive.current||signal.aborted)return;
   const current=microphoneIdentity(list,input),before=sample.identity;
   if(before&&current&&(before.deviceId!==current.deviceId||before.label!==current.label)){forget();setState("device_changed");setNote("Microphone changed. Please retest.");return;}
   const bound=before&&(current??before);
   const v:Verification={...(bound??{deviceId:"",deviceFingerprint:"",label:sample.label,selection:input,binding:"historical" as const}),version:1,verifiedAt:Date.now(),verificationLevel:verified};
   record.current=v;setPrevious(v);
   if(!saveVerification(browserStorage(),v))message+=" Current check succeeded, but it could not be saved. Retest on your next visit.";
   else if(!bound||!current)message+=" Successful check saved as history; device continuity must be confirmed before reuse.";
   else message+=" Check saved in this browser.";
   setState(verified==="speech"?"speech_verified":"signal_detected");setNote(message);setHeard("");
  }catch(e){if(alive.current&&!signal.aborted){if(captureError(e)==="permission_denied")forget();setState(captureError(e));setNote(captureError(e)==="permission_denied"?"Allow microphone access in browser settings, then retest.":"Unable to capture audio. Check your microphone and retest.");}}
  finally{clearTimeout(deadline);attempt.current=null;if(!unsafe){busyRef.current=false;onBusy(false);}if(alive.current){setRunning(false);setLevel(0);setPhase("idle");if(signal.aborted&&!unsafe){setState(prev=>prev==="permission_denied"?prev:changed.current?"recheck_required":"not_verified");setNote(changed.current?"Please retest your microphone.":timedOut?"Check timed out. Retest when ready.":"Check stopped. You can retest when ready.");setHeard("");}}}
 }
 const verified=state==="speech_verified",historical=!releaseBlocked&&!!previous&&previous.verificationLevel==="speech"&&!verified&&["continuity_pending","recheck_required","not_verified","recognition_failed","unavailable"].includes(state),compact=(verified||historical)&&!running;
 return <section aria-label="Microphone check" className="min-w-0 space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><h2 className={"flex items-center gap-2 text-sm font-semibold "+(verified?"text-emerald-300":"text-yellow-300")}><Mic size={16} aria-hidden="true"/>{historical&&!running?"Microphone previously verified":headings[state]}</h2>{compact?<p className="break-words text-sm">{historical?"Default microphone · Last check passed":"Default input · "+label}</p>:<p className="text-sm text-zinc-300">Test your microphone before joining.</p>}</div>{compact&&<div className="flex flex-wrap gap-2"><Button type="button" className="border border-zinc-600 bg-zinc-900 text-zinc-100" onClick={start} disabled={disabled||releaseBlocked}>Retest</Button><Button type="button" className="border border-zinc-600 bg-zinc-900 text-zinc-100" onClick={()=>{forget();setState("not_verified");setNote("Select a microphone to check.");}} disabled={disabled}>Change microphone</Button></div>}</div>
  {!compact&&<><label htmlFor="voice-check-device" className="block text-sm">Microphone</label><select id="voice-check-device" className="block w-full min-w-0 rounded border border-zinc-600 bg-zinc-950 p-2 text-sm focus-visible:outline-2 focus-visible:outline-yellow-400" value={selection} onChange={e=>select(e.target.value)} disabled={running||disabled}><option value="">Default microphone</option>{devices.filter(d=>d.kind==="audioinput"&&d.deviceId&&!["default","communications"].includes(d.deviceId)).map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Microphone "+(i+1)}</option>)}</select>
  <p className="break-words text-xs text-zinc-400">{label}. Non-default inputs use signal-only checks; live audio uses the browser default.</p>
  {running&&<div className="space-y-2 rounded border border-zinc-700 p-3"><p role="status" className="text-sm">{phase==="checking_signal"?"Checking microphone signal…":phase==="starting_recognition"?"Preparing voice recognition…":phase==="listening"?"Listening…":phase==="processing"?"Verifying microphone…":phase==="stopping"?"Stopping microphone check… Close any open permission prompt.":"Preparing microphone… Allow microphone access to continue."}</p>{phase==="checking_signal"&&<><p className="text-sm">Say anything to check your microphone.</p><meter aria-label="Measured microphone input level" min={0} max={0.2} value={Math.min(.2,level)} className="w-full"/></>}{showSentence(phase)&&<><p className="text-sm">Read this sentence aloud</p><p className="text-lg font-semibold">{TEST_SENTENCE}</p></>}</div>}
  {((running&&(phase==="listening"||phase==="processing")&&heard)||state==="recognition_failed"&&heard)&&<div><p className="text-sm">What we heard</p><p className="min-h-8 break-words rounded bg-zinc-900 p-2 text-sm" aria-live="polite">{heard}</p></div>}
  {running?<Button type="button" className="border border-zinc-600 bg-zinc-900 text-zinc-100" onClick={()=>{attempt.current?.abort();setPhase("stopping");setHeard("");}}>Cancel Voice Check</Button>:<Button className="w-full min-h-11" type="button" disabled={disabled||releaseBlocked||state==="continuity_pending"} onClick={start}>{state==="not_verified"?"Voice Check":"Retest Voice Check"}</Button>}</>}
  {historical&&!running&&<p className="text-xs text-zinc-400">Previous speech check passed. Current device or permission readiness could not be confirmed; Retest if needed.</p>}
  <p role="status" className="empty:hidden break-words text-xs text-zinc-300">{note}</p>
  <p className="text-xs text-zinc-400">Speech recognition may use your browser’s online service. BaldBoss receives no test audio or transcript. No Napster credits used.</p>
 </section>;
}
