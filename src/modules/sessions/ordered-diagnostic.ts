import type {VoiceEvent} from "@/integrations/napster/events";
import {visibleConversation,type Caption} from "./captions";
export function createOrderedDiagnostic(start=Date.now()){
 let seq=0,lastMs=0;const rows:Record<string,unknown>[]=[],ids=new Map<string,string>();
 const alias=(id:string|undefined)=>{if(!id)return undefined;if(!ids.has(id))ids.set(id,"a"+(ids.size+1));return ids.get(id);};
 return {observe(event:VoiceEvent,before:Caption[],after:Caption[],media:{userTalking:boolean;bossTalking:boolean}|null,now=Date.now()){
  if(event.type==="connection")return;
  const updated=after.find(x=>!before.includes(x));
  rows.push({n:++seq,ms:lastMs=Math.max(lastMs,now-start,0),kind:event.type,speaker:event.speaker,state:event.state,source:event.type==="speech"&&event.observation==="getter"?"getter":"native",item:alias(event.providerItemId),talk:alias(event.providerTalkId),previous:event.type==="transcript"?alias(event.previousItemId):undefined,response:event.type==="transcript"?alias(event.responseId):undefined,index:event.type==="transcript"?event.contentIndex:event.sentenceIndex,turn:alias(updated?.key),operation:updated?(before.some(x=>x.key===updated.key)?"updated":"created"):"unchanged",deferred:!!updated?.provisional,order:visibleConversation(after,now).slice(-24).map(x=>alias(x.key)),user:!!media?.userTalking,boss:!!media?.bossTalking});if(rows.length>80)rows.shift();
 },snapshot:()=>rows.slice()};
}
