"use client";
import {useActionState} from "react";
import {studioAction,type StudioState} from "@/app/(protected)/admin/studio/actions";
import {Button} from "@/common/components/ui/button";
import {configuredTools} from "../boss-tools";
import type {StagePlan} from "@/config/stage-plan";
export function BossToolsPanel({id,revision,plan,policy,research}:{id:string;revision:number;plan:StagePlan;policy:{allowVoiceDraftChanges?:boolean;pitchMaxExtensions:number};research:boolean}){
 const [state,action,pending]=useActionState<StudioState,FormData>(studioAction,{});
 const observed=state.tools?.bossId===id&&state.tools.revision===revision?state.tools:null,rows=configuredTools(plan,policy,research);
 return <details className="rounded-lg border border-zinc-700 p-3"><summary className="font-semibold">Tools &amp; Capabilities · {rows.length} registered tools</summary>
 <div className="mt-3 space-y-3"><p className="text-sm text-zinc-400">Registered application tools and configured stage permissions. Actual execution also requires an authorized active session, valid arguments, provider routing and server guards.</p>
 <form action={action} className="flex flex-wrap items-center gap-2"><input type="hidden" name="namespace" value="bosses"/><input type="hidden" name="operation" value="inspect-tools"/><input type="hidden" name="id" value={id}/><Button type="submit" disabled={pending}>{pending?"Checking…":"Check provider tools"}</Button><span className="text-xs text-zinc-400">Read-only · no connection or revision change</span></form>
 {state.error&&<p role="alert" className="text-sm text-red-300">{state.error}</p>}
 {observed?<p role="status" className="text-sm">Provider readback: {observed.attached.length}/{rows.length} registered tools attached as explicit functions · {observed.total} total attachments{observed.unreadable?" · "+observed.unreadable+" unreadable":""}{observed.unrecognized?" · "+observed.unrecognized+" other or non-explicit":""}. Checked {observed.checkedAt}.</p>:<p className="text-sm text-zinc-400">Provider attachments not checked for this revision.</p>}
 <div className="rounded border border-zinc-700 p-3 text-sm"><strong>Native web search</strong><p>Built-in provider capability, separate from callback tools.</p><p>Configured: {research?"Enabled":"Disabled"} · Provider: {observed?.nativeSearch==null?"Not verified":observed.nativeSearch?"Enabled":"Disabled"}</p><p className="text-xs text-zinc-400">Actual search results and citations depend on the provider.</p></div>
 <div className="space-y-2">{rows.map(t=><article key={t.name} className="rounded border border-zinc-700 p-3 space-y-1 min-w-0"><div className="flex flex-wrap items-start justify-between gap-2"><h4 className="font-medium">{t.title}</h4><span className="text-xs text-zinc-300">{observed?observed.attached.includes(t.name)?"Attached":observed.unreadable?"Not confirmed":"Not attached as explicit tool":"Not checked"}</span></div><code className="text-xs break-all text-zinc-400">{t.name}</code><p className="text-sm">{t.description}</p><p className="text-sm"><strong>Configured stages:</strong> {t.stages.map(s=>s.label+(s.optional?" (optional)":"")).join(" · ")||"None"}</p>{t.blocked&&<p className="text-sm text-yellow-300">{t.blocked}</p>}{t.condition&&<p className="text-xs text-zinc-400">{t.condition}</p>}</article>)}</div>
 <p className="text-sm text-zinc-400">Edit optional tool permissions under Edit configuration → Stage intent and behavior. Required platform operations cannot be removed. No new tools are registered here.</p></div></details>;
}
