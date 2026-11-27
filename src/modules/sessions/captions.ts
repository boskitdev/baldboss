import type {VoiceEvent} from "@/integrations/napster/events";
export type Caption={key:string;speaker:"user"|"boss";text:string;state:"partial"|"observed_end"|"completed"};
function lastPartial(rows:Caption[],speaker:Caption["speaker"]){for(let i=rows.length-1;i>=0;i--)if(rows[i].speaker===speaker&&rows[i].state==="partial")return i;return -1;}
export function accumulateCaption(rows:Caption[],event:VoiceEvent):Caption[]{
 if(event.type==="speech"){
  if(event.state==="started")return rows;
  const last=event.providerItemId?rows.findLastIndex(c=>c.key===event.speaker+":"+event.providerItemId&&c.state==="partial"):lastPartial(rows,event.speaker);
  return last<0?rows:rows.map((c,i)=>i===last?{...c,state:"observed_end"}:c);
 }
 if(event.type!=="transcript")return rows;
 const key=event.providerItemId?event.speaker+":"+event.providerItemId:null;
 let last=key?rows.findIndex(c=>c.key===key):lastPartial(rows,event.speaker);
 // If an end event preceded a completed snapshot without an item ID, merge only an exact prefix match
 // with the last same-speaker observation. Do not append completed snapshots as deltas.
 if(!key&&last<0&&event.state==="completed"){
  const candidate=rows.findLastIndex(c=>c.speaker===event.speaker);
  if(candidate>=0&&rows[candidate].state==="observed_end"&&event.text.startsWith(rows[candidate].text))last=candidate;
 }
 if(last>=0)return rows.map((c,i)=>i!==last?c:event.state==="completed"?{...c,text:(event.text||c.text).slice(0,16000),state:"completed"}:c.state==="completed"?c:{...c,text:(c.text+event.text).slice(0,16000)});
 if(!event.text.trim())return rows;
 return [...rows.slice(-49),{key:key??event.speaker+":local:"+String(Date.now())+":"+rows.length,speaker:event.speaker,text:event.text,state:event.state}];
}
