"use client";
import {useState} from "react";
export function BossPortrait({name,url,className=""}:{name:string;url:string;className?:string}){const [failed,setFailed]=useState(false);return <div className={"relative overflow-hidden bg-zinc-800 "+className}>{failed?<div role="img" aria-label={name+" portrait unavailable"} className="absolute inset-0 grid place-items-center text-center text-xs text-zinc-400">Portrait unavailable</div>:<img src={url} alt={name} onError={()=>setFailed(true)} className="h-full w-full object-cover object-center" decoding="async"/>}</div>}
