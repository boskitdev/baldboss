"use client";
import {useState,useRef} from "react";
import {useRouter} from "next/navigation";
import {recoverMeetingHistory} from "@/app/(protected)/meeting/actions";
export function HistoryRecovery({id}:{id:string}){const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),lock=useRef(false),router=useRouter();
 return <div className="rounded border border-zinc-700 p-3 text-sm"><p>Final history is not yet available. Billing is settled; recovering history never starts a connection or charges quota.</p><button disabled={busy} className="mt-2 rounded bg-zinc-800 p-2" onClick={async()=>{if(lock.current)return;lock.current=true;setBusy(true);setStatus("");try{const result=await recoverMeetingHistory(id);setStatus("History: "+result.status+" · Imported "+result.imported+" turns.");router.refresh();}catch{setStatus("History recovery unavailable; billing unchanged.");}finally{lock.current=false;setBusy(false);}}}>{busy?"Recovering…":"Recover final history"}</button><p role="status">{status}</p></div>;
}
