"use client";
import {useEffect,useState,useRef} from "react";
import {useRouter} from "next/navigation";
import {startMeeting} from "@/app/(protected)/meeting/actions";
import Link from "next/link";
import {Textarea} from "@/common/components/ui/textarea";
import {VoiceCheck} from "./voice-check";
import {Button} from "@/common/components/ui/button";
export function PreparationForm({bossId,controlled}:{bossId:string;controlled:boolean}){const router=useRouter(),admissionKey=useRef<string|null>(null),micBusy=useRef(false),startingRef=useRef(false),[busy,setBusy]=useState(false),[brief,setBrief]=useState(""),[consent,setConsent]=useState(false),[starting,setStarting]=useState(false),[error,setError]=useState("");
 useEffect(()=>{if(controlled)void import("@touchcastllc/napster-companion-api").catch(()=>{});},[controlled]);
 async function start(){if(!controlled||!consent||startingRef.current||micBusy.current)return;startingRef.current=true;micBusy.current=true;setStarting(true);setError("");try{admissionKey.current??=crypto.randomUUID();const r=await startMeeting({bossId,brief,admissionKey:admissionKey.current,consent:true},controlled);if(r.id)router.push("/meeting/"+r.id);else setError(r.error??"Admission unavailable");}catch{setError("Admission failed. Check your meeting history before retrying.");}finally{startingRef.current=false;micBusy.current=false;setStarting(false);}}
 return <div className="space-y-4"><label htmlFor="brief" className="block">Optional proposal brief</label><Textarea id="brief" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={16000} rows={5} placeholder="What idea would you like to evaluate?" aria-describedby="brief-note"/><p id="brief-note" className="text-sm text-zinc-400">The brief is sent only after authorized admission and connection creation.</p>
 <VoiceCheck busyRef={micBusy} onBusy={setBusy} disabled={starting}/>
 <p>Live meetings would send voice and proposal context to Napster for AI processing. Finalized text and evaluation evidence are stored in your private meeting history; the application does not record raw audio or video.</p><label className="flex gap-2"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I understand the processing and transcript disclosure.</label><p className="text-sm"><Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Usage terms</Link></p>
 <div className="flex flex-wrap gap-3"><Button disabled={!controlled||!consent||starting||busy} onClick={start}>{starting?"Reserving meeting…":controlled?"Start Meeting":"Start meeting — unavailable"}</Button>{error&&<p role="alert">{error}</p>}<Link href="/" className="p-2">Back to Boss selection</Link></div></div>
}
