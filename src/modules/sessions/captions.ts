import type {VoiceEvent} from "@/integrations/napster/events";
export type Caption={key:string;speaker:"user"|"boss";text:string;state:"partial"|"observed_end"|"completed";providerItemId?:string;providerTalkId?:string;interrupted?:boolean;sequence?:number;generation?:string;observedAt?:number;speechStarted?:boolean;speechEnded?:boolean;speechEndTalkId?:string;speechEndedAt?:number;contentIndex?:number;getterObserved?:boolean;prepared?:boolean;interruptionReason?:string;playbackStartedAt?:number;sentenceIndex?:number;proactive?:boolean;provisional?:boolean;previousItemId?:string;responseId?:string;providerSequence?:number;providerTimestamp?:number};
export const TURN_MATCH_MS=8000,REORDER_MS=1800;
// Keep identity separate from arrival order. A speech placeholder may acquire a different item ID.
function observeCaption(rows:Caption[],event:VoiceEvent,generation="current",now=Date.now()):Caption[]{
 if(event.type==="connection")return rows;
 const speaker=event.speaker,id=event.providerItemId,talk=event.providerTalkId??(event.type==="speech"&&speaker==="boss"?id:undefined);
 const match=(c:Caption)=>c.speaker===speaker&&(c.generation??"current")===generation;
 const fresh=(c:Caption)=>now-(c.speechEndedAt??c.observedAt??now)<=TURN_MATCH_MS;
 const exact=rows.findIndex(c=>match(c)&&((id&&c.providerItemId===id&&(event.type!=="transcript"||c.contentIndex===event.contentIndex||c.contentIndex===undefined))||(talk&&c.providerTalkId===talk&&(event.type!=="transcript"||c.contentIndex===event.contentIndex||c.contentIndex===undefined))||(id&&c.providerTalkId===id&&(!c.providerItemId||c.providerItemId===id))||(event.type==="transcript"&&event.responseId&&c.responseId===event.responseId&&(!id||!c.providerItemId||id===c.providerItemId)&&(c.contentIndex===undefined||event.contentIndex===undefined||c.contentIndex===event.contentIndex))));
 const last=rows.length-1,adjacent=last>=0&&match(rows[last])&&fresh(rows[last])?last:-1;
 const patch=(i:number,v:Partial<Caption>)=>rows.map((c,n)=>n===i?{...c,...v}:c);
 const append=(v:Partial<Caption>,before=-1)=>{const sequence=Math.max(0,...rows.map(c=>c.sequence??0))+1;const next={key:generation+":"+sequence,speaker,text:"",state:"partial" as const,generation,sequence,observedAt:now,...v};return before<0?[...rows,next]:[...rows.slice(0,before),next,...rows.slice(before)];};
 const unique=(filter:(c:Caption)=>boolean)=>{const candidates=rows.map((c,i)=>match(c)&&fresh(c)&&filter(c)?i:-1).filter(i=>i>=0);return candidates.length===1?candidates[0]:-1;};
 if(event.type==="speech"){
  if(event.state==="started"||event.state==="preparing"){
   const start=event.state==="started",v:Partial<Caption>={...(start?{speechStarted:true,playbackStartedAt:now}:{prepared:true}),...(event.sentenceIndex!==undefined?{sentenceIndex:event.sentenceIndex}:{}),...(event.proactive?{proactive:true}:{}),...(event.observation==="getter"?{getterObserved:true}:{}),...(talk?{providerTalkId:talk}:id?{providerItemId:id}:{})};
   if(exact>=0)return patch(exact,{...v,...(rows[exact].playbackStartedAt!==undefined?{playbackStartedAt:rows[exact].playbackStartedAt}:{}),...(rows[exact].speechEnded?{speechEnded:true}:{})});
   // Getter notifications confirm an already observed open turn even if the other speaker interleaved. They carry no new identity.
   if(start&&event.observation==="getter"&&!id&&!talk&&unique(c=>c.speechStarted===true&&!c.speechEnded&&!c.interrupted)>=0)return rows;
   if(speaker==="user"&&!id&&adjacent>=0&&rows[adjacent].state==="partial"&&event.observation!=="getter")return rows;
   const open=unique(c=>!rows.slice(rows.indexOf(c)+1).some(x=>x.speaker==="user"&&(x.text||x.speechStarted))&&!c.speechEnded&&(!c.speechStarted||c.getterObserved===true)&&(!talk||!c.providerTalkId)&&(!id||speaker==="boss"||!c.providerItemId));
   if(open>=0)return patch(open,{...v,...(rows[open].playbackStartedAt!==undefined?{playbackStartedAt:rows[open].playbackStartedAt}:{})});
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
 if(i>=0){const c=rows[i];if(c.state==="completed")return rows;const value=event.state==="completed"?event.text||c.text:event.text.startsWith(c.text)?event.text:c.text+event.text;return patch(i,{...(id?{providerItemId:id}:{}),...(talk?{providerTalkId:talk}:{}),...(event.contentIndex!==undefined?{contentIndex:event.contentIndex}:{}),previousItemId:event.previousItemId??c.previousItemId,responseId:event.responseId??c.responseId,providerSequence:event.providerSequence??c.providerSequence,providerTimestamp:event.providerTimestamp??c.providerTimestamp,...(event.proactive?{proactive:true}:{}),text:value.slice(0,16000),state:event.state==="completed"?"completed":c.state});}
 if(!event.text.trim())return rows;
 if(!id&&adjacent>=0&&event.state==="completed"&&rows[adjacent].state==="completed"&&rows[adjacent].text===event.text)return rows;
 // With no speech observation or correlation we preserve arrival order: guessing
 // that an arbitrary late user transcript caused the last response is unsafe.
 return append({text:event.text.slice(0,16000),state:event.state,previousItemId:event.previousItemId,responseId:event.responseId,providerSequence:event.providerSequence,providerTimestamp:event.providerTimestamp,proactive:event.proactive,...(id?{providerItemId:id}:{}),...(talk?{providerTalkId:talk}:{}),...(event.contentIndex!==undefined?{contentIndex:event.contentIndex}:{})});
}
// Canonical order is distinct from observation sequence (stable React key).
// Provider causal identity wins; fallback only links an unresolved response
// to a late user turn observed while that response is pending/playing.
export function accumulateCaption(rows:Caption[],event:VoiceEvent,generation="current",now=Date.now()):Caption[]{
 const next=observeCaption(rows,event,generation,now);
 if(next===rows||event.type==="connection")return next;
 const list=next.slice();
 const changed=list.find(c=>!rows.includes(c)&&c.generation===generation);
 if(!changed)return next;
 const index=list.indexOf(changed);
 if(changed.speaker==="boss"){
  const prior=list.slice(0,index).filter(c=>c.generation===generation);
  const previousBoss=prior.findLastIndex(c=>c.speaker==="boss");
  const causal=changed.previousItemId?list.find(c=>c.generation===generation&&c.providerItemId===changed.previousItemId):undefined;
  const user=prior.slice(previousBoss+1).some(c=>c.speaker==="user"&&!!c.text);
  list[index]={...changed,provisional:!changed.proactive&&!causal&&!user&&previousBoss>=0};
 }
 // Only a pending, non-proactive Boss utterance is eligible for the missing
 // user-start fallback. A user starting to interrupt an audible answer is
 // not moved backwards; a late transcript without a speech marker may be.
 if(changed.speaker==="user"&&event.type==="speech"&&event.state==="started"&&!changed.text){const candidate=list.slice(0,index).findLastIndex(c=>c.generation===generation&&c.speaker==="boss"&&c.provisional&&!c.speechStarted&&!c.interrupted);if(candidate>=0){list.splice(index,1);list.splice(candidate,0,changed);}}
 if(changed.speaker==="user"&&changed.text){
  const causal=list.findIndex(c=>c.generation===generation&&c.speaker==="boss"&&!!changed.providerItemId&&c.previousItemId===changed.providerItemId);
  const prior=list.slice(0,index).findLastIndex(c=>c.generation===generation&&c.speaker==="boss");
  const candidate=causal>=0?causal:prior>=0&&list[prior].provisional&&!changed.speechStarted&&!list[prior].interrupted&&now-(list[prior].speechEndedAt??list[prior].playbackStartedAt??list[prior].observedAt??now)<=TURN_MATCH_MS&&(!list[prior].speechEnded||now-(list[prior].speechEndedAt??0)<1000)?prior:-1;
  if(candidate>=0&&candidate<index){const boss=list[candidate];list[candidate]={...boss,provisional:false};list.splice(index,1);list.splice(candidate,0,changed);}
  else if(index>=0){const following=list[index+1];if(following?.speaker==="boss"&&following.provisional)list[index+1]={...following,provisional:false};}
 }
 // Explicit previous-item metadata also handles a response observed first.
 for(let i=0;i<list.length;i++){const item=list[i];if(!item.previousItemId)continue;const prev=list.findIndex(c=>c.generation===item.generation&&c.providerItemId===item.previousItemId);if(prev>i){list.splice(i,1);list.splice(prev,0,{...item,provisional:false});break;}}
 return list;
}
export function visibleConversation(rows:Caption[],now:number){
 const pending=rows.findIndex(c=>c.speaker==="user"&&c.speechStarted&&!c.text&&now-(c.speechEndedAt??c.observedAt??now)<REORDER_MS);
 return rows.filter((c,i)=>!c.provisional&&(pending<0||i<=pending||c.speaker==="user")&&(c.text||c.speaker==="user"&&c.speechStarted&&now-(c.speechEndedAt??c.observedAt??now)<TURN_MATCH_MS));
}
export function provisionalConversation(rows:Caption[],now=Date.now()){const visible=new Set(visibleConversation(rows,now).map(c=>c.key));return rows.filter(c=>c.text&&!visible.has(c.key));}
export function activeBossCaption(rows:Caption[],bossTalking:boolean,now:number,wordsPerMinute=150){
 if(!bossTalking)return undefined;
 const active=rows.findLast(c=>c.speaker==="boss"&&c.speechStarted);
 if(!active||active.speechEnded||active.interrupted||!active.text||rows.some(c=>c.interrupted&&c.generation===active.generation&&((active.providerTalkId&&c.providerTalkId===active.providerTalkId)||(active.responseId&&c.responseId===active.responseId))))return undefined;
 const words=active.text.trim().split(/\s+/),elapsed=Math.max(0,now-(active.playbackStartedAt??active.observedAt??now));
 const phraseWords=6,offset=Math.min(Math.max(0,Math.floor((words.length-1)/phraseWords)*phraseWords),Math.floor(elapsed/(60000*phraseWords/Math.max(90,Math.min(220,wordsPerMinute))))*phraseWords);
 const text=words.slice(offset,offset+phraseWords).join(" ");
 return {...active,text:text+(offset+phraseWords<words.length?" …":"")};
}

// Presentation-only: only the latest user utterance, not old completed turns.
export function activeUserCaption(rows:Caption[],userTalking:boolean,now:number){const current=rows.findLast(c=>c.speaker==="user");if(!current)return undefined;if(userTalking)return current.speechStarted&&!current.speechEnded?current:undefined;return current.state==="completed"&&now-(current.speechEndedAt??current.observedAt??0)<=3000?current:undefined;}
// Mark only the exact playback observed at request time; preserve canonical order and text.
export function interruptCaption(rows:Caption[],key:string|undefined,now=Date.now()){if(!key)return rows;return rows.map(c=>c.key===key&&c.speaker==="boss"?{...c,interrupted:true,speechEnded:true,speechEndedAt:c.speechEndedAt??now,interruptionReason:"manual_interrupt",state:c.state==="completed"?"completed" as const:"observed_end" as const}:c);}
