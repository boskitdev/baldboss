"use client";
import { useEffect,useId,useState } from "react";
import { Input,type InputProps } from "@/common/components/ui/input";
import { slugify } from "@/common/utils/slug";
import { slugSchema,type SlugNamespace } from "@/common/validation/slug.schema";
export type SlugInputProps=Omit<InputProps,"onChange"|"type"|"value">&{value:string;onValueChange:(value:string)=>void;namespace?:SlugNamespace;excludeId?:string};
export function SlugInput({value,onValueChange,namespace,excludeId,...props}:SlugInputProps){
 const statusId=useId(),[availability,setAvailability]=useState<{key:string;state:"checking"|"available"|"taken"|"error"}|null>(null);
 const valid=slugSchema.safeParse(value).success, key=[namespace,value,excludeId].join(":");
 useEffect(()=>{
  if(!namespace||!valid)return;
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
   setAvailability({key,state:"checking"});
   try{
    const query=new URLSearchParams({namespace,slug:value});if(excludeId)query.set("excludeId",excludeId);
    const response=await fetch("/api/admin/slug?"+query,{signal:controller.signal,cache:"no-store"});
    if(!response.ok)throw Error("Unavailable");
    const result=await response.json();
    if(!controller.signal.aborted)setAvailability({key,state:result.available===true?"available":"taken"});
   }catch{if(!controller.signal.aborted)setAvailability({key,state:"error"});}
  },350);
  return()=>{clearTimeout(timer);controller.abort();};
 },[namespace,valid,value,excludeId,key]);
 const state=availability?.key===key?availability.state:null;
 const message=!value?"":!valid?"Enter a valid, non-reserved slug.":!namespace?"":state==="available"?"Slug available.":state==="taken"?"Slug already in use.":state==="error"?"Availability could not be checked.":"Checking availability…";
 return <div><Input {...props} aria-invalid={!!value&&(!valid||state==="taken")} aria-describedby={[props["aria-describedby"],statusId].filter(Boolean).join(" ")} type="text" value={value} onChange={event=>onValueChange(slugify(event.target.value))} autoCapitalize="none" spellCheck={false}/><p id={statusId} aria-live="polite" className="mt-1 text-sm text-zinc-400">{message}</p></div>;
}
