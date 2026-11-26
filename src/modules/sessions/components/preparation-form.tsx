"use client";
import {useState} from "react";
import Link from "next/link";
import {Textarea} from "@/common/components/ui/textarea";
import {Button} from "@/common/components/ui/button";
export function PreparationForm(){const [status,setStatus]=useState("Microphone not checked."),[devices,setDevices]=useState<MediaDeviceInfo[]>([]),[device,setDevice]=useState(""),[busy,setBusy]=useState(false);
 async function check(){setBusy(true);let stream:MediaStream|undefined;try{if(!navigator.mediaDevices?.getUserMedia)throw Error("Unavailable");stream=await navigator.mediaDevices.getUserMedia({audio:device?{deviceId:{exact:device}}:true});setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="audioinput"));setStatus("Microphone permission granted. Test stream stopped.");}catch{setStatus("Microphone unavailable or permission denied. Check browser permissions.");}finally{stream?.getTracks().forEach(t=>t.stop());setBusy(false);}}
 return <div className="space-y-4"><label htmlFor="brief" className="block">Optional proposal brief</label><Textarea id="brief" maxLength={16000} rows={5} placeholder="What idea would you like to evaluate?" aria-describedby="brief-note"/><p id="brief-note" className="text-sm text-zinc-400">Preparation only. No brief is sent to Napster.</p>
 <label htmlFor="device">Microphone</label><select id="device" className="block w-full rounded border border-zinc-600 bg-zinc-950 p-2" value={device} onChange={e=>setDevice(e.target.value)}><option value="">Default microphone</option>{devices.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Microphone "+(i+1)}</option>)}</select><Button type="button" onClick={check} disabled={busy}>{busy?"Checking…":"Test microphone permission"}</Button><p role="status">{status}</p>
 <p>Live meetings would send voice and proposal context to Napster for AI processing. Finalized text and evaluation evidence are stored in your private meeting history; the application does not record raw audio or video.</p><label className="flex gap-2"><input type="checkbox"/> I understand the processing and transcript disclosure.</label>
 <div className="flex flex-wrap gap-3"><Button disabled>Start meeting — unavailable</Button><Link href="/" className="p-2">Cancel</Link></div></div>
}
