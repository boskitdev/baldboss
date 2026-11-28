import type {VoiceEvent} from "@/integrations/napster/events";
export type Caption={key:string;speaker:"user"|"boss";text:string;state:"partial"|"observed_end"|"completed";providerItemId?:string;providerTalkId?:string;interrupted?:boolean;sequence?:number;generation?:string;observedAt?:number;speechStarted?:boolean;speechEnded?:boolean;speechEndTalkId?:string;speechEndedAt?:number};
// Sequence is assigned to the first observation, never to completion. Only exact IDs may reach across intervening turns.
export function accumulateCaption(rows:Caption[],event:VoiceEvent,generation="current",now=Date.now()):Caption[]{
 if(event.type==="connection")return rows;
 const id=event.providerItemId,speaker=event.speaker;
 const match=(c:Caption)=>c.speaker===speaker&&(c.generation??"current")===generation;
 const exact=id?rows.findIndex(c=>match(c)&&(c.providerItemId===id||c.providerTalkId===id)):-1;
 const last=rows.length-1,adjacent=last>=0&&match(rows[last])&&now-(rows[last].observedAt??now)<=5000?last:-1;
 const patch=(i:number,v:Partial<Caption>)=>rows.map((c,n)=>n===i?{...c,...v}:c);
 const append=(v:Partial<Caption>)=>{const sequence=(rows.at(-1)?.sequence??rows.length)+1;const retained=rows.map(c=>!c.text&&c.state==="partial"&&now-(c.observedAt??now)>5000?{...c,state:"observed_end" as const}:c);return [...retained,{key:generation+":"+sequence,speaker,text:"",state:"partial" as const,generation,sequence,observedAt:now,...v}];};
 if(event.type==="speech"){
  if(event.state==="started"){
   if(!id&&speaker==="user"&&adjacent>=0&&rows[adjacent].state==="partial")return rows;
   if(exact>=0)return rows[exact].speechStarted?rows:patch(exact,{speechStarted:true,...(speaker==="boss"&&id?{providerTalkId:id}:{})});
   if(adjacent>=0&&!rows[adjacent].speechStarted&&!rows[adjacent].speechEnded&&(!id||speaker==="boss"&&!rows[adjacent].providerTalkId))return patch(adjacent,{speechStarted:true,...(id?(speaker==="boss"?{providerTalkId:id}:{providerItemId:id}):{})});
   return append({speechStarted:true,...(id?(speaker==="boss"?{providerTalkId:id}:{providerItemId:id}):{})});
  }
  const i=exact>=0?exact:!id&&adjacent>=0&&(rows[adjacent].speechStarted||rows[adjacent].state==="partial")&&!rows[adjacent].speechEnded?adjacent:-1;
  if(i<0)return rows;
  return patch(i,{speechEnded:true,speechEndedAt:now,...(speaker==="boss"&&id&&rows[i].providerTalkId===id?{speechEndTalkId:id}:{}),state:rows[i].state==="completed"?"completed":"observed_end",...(event.state==="canceled"?{interrupted:true}:{})});
 }
 let i=exact;
 // No-ID or different ID fallback is restricted to the immediately adjacent fresh turn.
 if(i<0&&adjacent>=0){const c=rows[adjacent];if(c.state!=="completed"&&(!id||!c.providerItemId)&&!c.interrupted&&(!c.speechEnded||event.state==="completed"&&!!c.text&&event.text.startsWith(c.text)))i=adjacent;}
 if(i>=0){const c=rows[i];if(c.state==="completed")return rows;const value=event.state==="completed"?event.text||c.text:event.text.startsWith(c.text)?event.text:c.text+event.text;return patch(i,{...(id?{providerItemId:id}:{}),text:value.slice(0,16000),state:event.state==="completed"?"completed":c.state});}
 if(!event.text.trim())return rows;
 if(!id&&adjacent>=0&&event.state==="completed"&&rows[adjacent].state==="completed"&&rows[adjacent].text===event.text)return rows;
 return append({text:event.text.slice(0,16000),state:event.state,...(id?{providerItemId:id}:{})});
}
