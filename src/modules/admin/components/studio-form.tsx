"use client";
import {useActionState,useState,useId} from "react";
import {studioAction,type StudioState} from "@/app/(protected)/admin/studio/actions";
import {SlugInput} from "@/common/components/form/slug-input";
import {Textarea} from "@/common/components/ui/textarea";
import {Button} from "@/common/components/ui/button";
type Namespace="criteria"|"rubrics"|"bosses";
export function StudioForm({namespace,id,draftId,slug:initialSlug,configuration,label}:{namespace:Namespace;id?:string;draftId?:string;slug:string;configuration:object;label:string}){
 const [slug,setSlug]=useState(initialSlug),[state,action,pending]=useActionState<StudioState,FormData>(studioAction,{}),uid=useId();
 return <form action={action} className="space-y-3 rounded-lg border border-zinc-700 p-4"><input type="hidden" name="namespace" value={namespace}/><input type="hidden" name="operation" value="save"/>{id&&<input type="hidden" name="id" value={id}/>} {draftId&&<input type="hidden" name="draftId" value={draftId}/>}
 <label htmlFor={uid+"slug"} className="block text-sm font-medium">Slug</label><SlugInput id={uid+"slug"} name="slug" value={slug} onValueChange={setSlug} readOnly={!!id} namespace={namespace} excludeId={id} required/>
 <label htmlFor={uid+"config"} className="block text-sm font-medium">Configuration (JSON)</label><Textarea id={uid+"config"} name="configuration" rows={14} defaultValue={JSON.stringify(configuration,null,2)} required className="font-mono text-xs"/>
 <Button type="submit" disabled={pending}>{pending?"Saving…":label}</Button><p role={state.error?"alert":"status"} className="text-sm">{state.error||state.success}</p></form>
}
export function StudioOperation({namespace,id,draftId,operation,label}:{namespace:Namespace;id:string;draftId?:string;operation:"publish"|"archive"|"default";label:string}){
 const [state,action,pending]=useActionState<StudioState,FormData>(studioAction,{});
 return <form action={action} className="inline-flex flex-col gap-1"><input type="hidden" name="namespace" value={namespace}/><input type="hidden" name="id" value={id}/>{draftId&&<input type="hidden" name="draftId" value={draftId}/>}<input type="hidden" name="operation" value={operation}/><Button type="submit" disabled={pending}>{label}</Button><span role={state.error?"alert":"status"} className="text-xs">{state.error||state.success}</span></form>
}
