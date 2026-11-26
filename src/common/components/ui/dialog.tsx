"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./button";
export function Dialog({open,onOpenChange,title,children}:{open:boolean;onOpenChange:(open:boolean)=>void;title:string;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null), titleId=useId();
 useEffect(()=>{const el=ref.current;if(!el)return;if(open&&!el.open)el.showModal();else if(!open&&el.open)el.close();},[open]);
 return <dialog ref={ref} aria-labelledby={titleId} onCancel={e=>{e.preventDefault();onOpenChange(false);}} onClose={()=>{if(open)onOpenChange(false);}} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-lg border border-zinc-700 bg-zinc-900 p-6 text-zinc-100 backdrop:bg-black/70">
 <div className="mb-4 flex items-center justify-between gap-4"><h2 id={titleId} className="text-xl font-semibold">{title}</h2><Button aria-label="Close dialog" onClick={()=>onOpenChange(false)}>Close</Button></div>{children}</dialog>;
}
