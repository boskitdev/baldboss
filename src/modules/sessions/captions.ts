import type {VoiceEvent} from "@/integrations/napster/events";
export type Caption={key:string;speaker:"user"|"boss";text:string;state:"partial"|"observed_end"};
function lastPartial(rows:Caption[],speaker:Caption["speaker"]){for(let i=rows.length-1;i>=0;i--)if(rows[i].speaker===speaker&&rows[i].state==="partial")return i;return -1;}
export function accumulateCaption(rows:Caption[],event:VoiceEvent):Caption[]{
 if(event.type==="speech"){
  const last=lastPartial(rows,event.speaker);
  return last<0?rows:rows.map((c,i)=>i===last?{...c,state:"observed_end"}:c);
 }
 if(event.type!=="transcript")return rows;
 const key=event.providerItemId?event.speaker+":"+event.providerItemId:null;
 const last=key?rows.findIndex(c=>c.key===key):lastPartial(rows,event.speaker);
 if(last>=0)return rows.map((c,i)=>i===last?{...c,text:(c.text+event.text).slice(0,16000)}:c);
 return [...rows.slice(-19),{key:key??event.speaker+":local:"+String(Date.now())+":"+rows.length,speaker:event.speaker,text:event.text,state:"partial"}];
}
