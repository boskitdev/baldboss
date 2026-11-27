"use client";
import {useState,useRef} from "react";
import {useRouter} from "next/navigation";
import {startControlledMeeting} from "@/app/(protected)/meeting/actions";
import Link from "next/link";
import {Textarea} from "@/common/components/ui/textarea";
import {Button} from "@/common/components/ui/button";
export function PreparationForm({bossId,controlled}:{bossId:string;controlled:boolean}){const router=useRouter(),admissionKey=useRef<string|null>(null),micBusy=useRef(false),[brief,setBrief]=useState(""),[consent,setConsent]=useState(false),[starting,setStarting]=useState(false),[error,setError]=useState("");
 async function start(){if(!controlled||!consent||starting||micBusy.current)return;setStarting(true);setError("");try{admissionKey.current??=crypto.randomUUID();const r=await startControlledMeeting({bossId,brief,admissionKey:admissionKey.current});if(r.id)router.push("/meeting/"+r.id);else setError(r.error??"Admission unavailable");}catch{setError("Admission failed. Check your meeting history before retrying.");}finally{setStarting(false);}}const [status,setStatus]=useState("Microphone not checked."),[devices,setDevices]=useState<MediaDeviceInfo[]>([]),[device,setDevice]=useState(""),[busy,setBusy]=useState(false);
 async function check(){
  if(micBusy.current||starting)return;micBusy.current=true;setBusy(true);let stream:MediaStream|undefined,context:AudioContext|undefined;
  try{
   if(!navigator.mediaDevices?.getUserMedia)throw Error("Unavailable");
   stream=await navigator.mediaDevices.getUserMedia({audio:device?{deviceId:{exact:device}}:true,video:false});
   const track=stream.getAudioTracks()[0];if(!track)throw Error("No audio track");
   setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="audioinput"));
   const label=track.label||"Browser default input";setStatus("Speak for two seconds to check the input signal.");
   let peak=0;
   if(typeof AudioContext!=="undefined"){
    context=new AudioContext();await context.resume();
    const source=context.createMediaStreamSource(stream),analyser=context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
    const samples=new Float32Array(analyser.fftSize),until=Date.now()+2000;
    while(Date.now()<until){analyser.getFloatTimeDomainData(samples);const rms=Math.sqrt(samples.reduce((n,v)=>n+v*v,0)/samples.length);peak=Math.max(peak,rms);await new Promise(r=>setTimeout(r,80));}
    source.disconnect();analyser.disconnect();
   }
   const capture=peak>=0.005?"Signal detected":"No clear signal measured";
   setStatus(label+" · "+capture+". Test stream released. SDK uses the browser default microphone; this test does not select the live SDK device.");
   try{sessionStorage.setItem("bb-mic-preflight",JSON.stringify({label,capture,at:Date.now(),defaultInput:!device}));}catch{/* private browsing may disable storage */}
  }catch{setStatus("Microphone unavailable or permission denied. Check browser permissions.");try{sessionStorage.removeItem("bb-mic-preflight");}catch{}}
  finally{stream?.getTracks().forEach(t=>t.stop());try{await context?.close();}catch{}micBusy.current=false;setBusy(false);}
 }
 return <div className="space-y-4"><label htmlFor="brief" className="block">Optional proposal brief</label><Textarea id="brief" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={16000} rows={5} placeholder="What idea would you like to evaluate?" aria-describedby="brief-note"/><p id="brief-note" className="text-sm text-zinc-400">The brief is sent only after authorized admission and connection creation.</p>
 <label htmlFor="device">Microphone</label><select id="device" className="block w-full rounded border border-zinc-600 bg-zinc-950 p-2" value={device} onChange={e=>setDevice(e.target.value)}><option value="">Default microphone</option>{devices.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Microphone "+(i+1)}</option>)}</select><Button type="button" onClick={check} disabled={busy||starting}>{busy?"Checking…":"Test microphone signal"}</Button><p role="status">{status}</p>
 <p>Live meetings would send voice and proposal context to Napster for AI processing. Finalized text and evaluation evidence are stored in your private meeting history; the application does not record raw audio or video.</p><label className="flex gap-2"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I understand the processing and transcript disclosure.</label><p className="text-sm"><Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Usage terms</Link></p>
 <div className="flex flex-wrap gap-3"><Button disabled={!controlled||!consent||starting||busy} onClick={start}>{starting?"Reserving meeting…":controlled?"Start controlled meeting":"Start meeting — unavailable"}</Button>{error&&<p role="alert">{error}</p>}<Link href="/" className="p-2">Cancel</Link></div></div>
}
