import type {VoiceEvent} from "@/integrations/napster/events";
export type Caption={key:string;speaker:"user"|"boss";text:string;state:"partial"|"observed_end"|"completed";providerItemId?:string;providerTalkId?:string;interrupted?:boolean;sequence?:number;generation?:string;observedAt?:number;speechStarted?:boolean;speechEnded?:boolean;speechEndTalkId?:string;speechEndedAt?:number;contentIndex?:number;getterObserved?:boolean;prepared?:boolean;interruptionReason?:string};
export const TURN_MATCH_MS=8000,REORDER_MS=1800;
// Keep identity separate from arrival order. A speech placeholder may acquire a different item ID.
export function accumulateCaption(rows:Caption[],event:VoiceEvent,generation="current",now=Date.now()):Caption[]{
 if(event.type==="connection")return rows;
 const speaker=event.speaker,id=event.providerItemId,talk=event.providerTalkId??(event.type==="speech"&&speaker==="boss"?id:undefined);
 const match=(c:Caption)=>c.speaker===speaker&&(c.generation??"current")===generation;
 const fresh=(c:Caption)=>now-(c.speechEndedAt??c.observedAt??now)<=TURN_MATCH_MS;
 const exact=rows.findIndex(c=>match(c)&&((id&&c.providerItemId===id&&(event.type!=="transcript"||c.contentIndex===event.contentIndex||c.contentIndex===undefined))||(talk&&c.providerTalkId===talk&&(event.type!=="transcript"||c.contentIndex===event.contentIndex||c.contentIndex===undefined))||(id&&c.providerTalkId===id&&(!c.providerItemId||c.providerItemId===id))));
 const last=rows.length-1,adjacent=last>=0&&match(rows[last])&&fresh(rows[last])?last:-1;
 const patch=(i:number,v:Partial<Caption>)=>rows.map((c,n)=>n===i?{...c,...v}:c);
 const append=(v:Partial<Caption>,before=-1)=>{const sequence=Math.max(0,...rows.map(c=>c.sequence??0))+1;const next={key:generation+":"+sequence,speaker,text:"",state:"partial" as const,generation,sequence,observedAt:now,...v};return before<0?[...rows,next]:[...rows.slice(0,before),next,...rows.slice(before)];};
 const unique=(filter:(c:Caption)=>boolean)=>{const candidates=rows.map((c,i)=>match(c)&&fresh(c)&&filter(c)?i:-1).filter(i=>i>=0);return candidates.length===1?candidates[0]:-1;};
 if(event.type==="speech"){
  if(event.state==="started"||event.state==="preparing"){
   const start=event.state==="started",v:Partial<Caption>={...(start?{speechStarted:true}:{prepared:true}),...(event.observation==="getter"?{getterObserved:true}:{}),...(talk?{providerTalkId:talk}:id?{providerItemId:id}:{})};
   if(exact>=0)return patch(exact,v);
   if(speaker==="user"&&!id&&adjacent>=0&&rows[adjacent].state==="partial"&&event.observation!=="getter")return rows;
   const open=unique(c=>!rows.slice(rows.indexOf(c)+1).some(x=>x.speaker==="user"&&(x.text||x.speechStarted))&&!c.speechEnded&&(!c.speechStarted||c.getterObserved===true)&&(!talk||!c.providerTalkId)&&(!id||speaker==="boss"||!c.providerItemId));
   if(open>=0)return patch(open,v);
   // Duplicate no-ID speech notifications from SDK and getter must not create two turns.
   if(!id&&adjacent>=0&&!rows[adjacent].speechEnded&&rows[adjacent].speechStarted)return rows;
   return append(v);
  }
  const i=exact>=0?exact:!id&&!talk&&adjacent>=0&&!rows[adjacent].speechEnded&&(rows[adjacent].speechStarted||rows[adjacent].state==="partial")?adjacent:unique(c=>!c.speechEnded&&(c.speechStarted===true||c.prepared===true)&&(!talk||!c.providerTalkId)&&(!id||speaker==="boss"||!c.providerItemId));
  if(i<0)return rows;
  if(rows[i].speechEnded&&event.observation==="getter")return rows;
  return patch(i,{speechEnded:true,speechEndedAt:now,...(talk?{providerTalkId:talk,speechEndTalkId:talk}:{}),state:rows[i].state==="completed"?"completed":"observed_end",...(event.state==="canceled"?{interrupted:true,...(event.reason?{interruptionReason:event.reason}:{})}:{})});
 }
 let i=exact;
 // A single recent unresolved speech placeholder is safe to associate even when
 // assistant text arrived in between. Never attach to a completed or ambiguous turn.
 if(i<0)i=unique(c=>c.speechStarted===true&&!c.providerItemId&&!c.interrupted&&c.state!=="completed"&&(!talk||!c.providerTalkId||c.providerTalkId===talk)&&!rows.slice(rows.indexOf(c)+1).some(x=>x.speaker==="user"&&(x.text||x.speechStarted)));
 if(i<0&&adjacent>=0){const c=rows[adjacent];if(c.state!=="completed"&&(!id||!c.providerItemId)&&!c.interrupted&&(!c.speechEnded||event.state==="completed"&&!!c.text&&event.text.startsWith(c.text)))i=adjacent;}
 if(i>=0){const c=rows[i];if(c.state==="completed")return rows;const value=event.state==="completed"?event.text||c.text:event.text.startsWith(c.text)?event.text:c.text+event.text;return patch(i,{...(id?{providerItemId:id}:{}),...(talk?{providerTalkId:talk}:{}),...(event.contentIndex!==undefined?{contentIndex:event.contentIndex}:{}),text:value.slice(0,16000),state:event.state==="completed"?"completed":c.state});}
 if(!event.text.trim())return rows;
 if(!id&&adjacent>=0&&event.state==="completed"&&rows[adjacent].state==="completed"&&rows[adjacent].text===event.text)return rows;
 // With no speech observation or correlation we preserve arrival order: guessing
 // that an arbitrary late user transcript caused the last response is unsafe.
 return append({text:event.text.slice(0,16000),state:event.state,...(id?{providerItemId:id}:{}),...(talk?{providerTalkId:talk}:{}),...(event.contentIndex!==undefined?{contentIndex:event.contentIndex}:{})});
}
// Hold subsequent rows briefly while a known user turn is awaiting recognition.
// The placeholder stays in place if recognition arrives after the bounded hold.
export function visibleConversation(rows:Caption[],now:number){
 const pending=rows.findIndex(c=>c.speaker==="user"&&c.speechStarted&&!c.text&&now-(c.speechEndedAt??c.observedAt??now)<REORDER_MS);
 return (pending<0?rows:rows.slice(0,pending+1)).filter(c=>c.text||c.speaker==="user"&&c.speechStarted&&now-(c.speechEndedAt??c.observedAt??now)<TURN_MATCH_MS);
}
export function activeBossCaption(rows:Caption[],bossTalking:boolean,now:number){
 if(!bossTalking)return undefined;
 const active=rows.findLast(c=>c.speaker==="boss"&&c.speechStarted&&!c.speechEnded&&!c.interrupted);
 if(!active||!active.text||now-(active.observedAt??now)>30000)return undefined;
 // No word timestamps in the verified Web SDK contract. Show only a short
 // current-utterance excerpt, explicitly approximate, never the whole reply.
 const text=active.text.trim().split(/\s+/).slice(0,12).join(" ");
 return {...active,text:text+(text.length<active.text.length?" …":"")};
}
