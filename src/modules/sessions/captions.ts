import type {VoiceEvent} from "@/integrations/napster/events";
export type Caption={key:string;speaker:"user"|"boss";text:string;state:"partial"|"observed_end"|"completed";providerItemId?:string;interrupted?:boolean;sequence?:number};
function lastPartial(rows:Caption[],speaker:Caption["speaker"]){for(let i=rows.length-1;i>=0;i--)if(rows[i].speaker===speaker&&rows[i].state==="partial")return i;return -1;}
function nextSequence(rows:Caption[]){return (rows.at(-1)?.sequence??rows.length)+1;}
function append(rows:Caption[],event:{speaker:Caption["speaker"];providerItemId?:string},text:string,state:Caption["state"]){const sequence=nextSequence(rows);return [...rows.slice(-99),{key:event.providerItemId?event.speaker+":"+event.providerItemId:event.speaker+":local:"+sequence,speaker:event.speaker,text,state,providerItemId:event.providerItemId,sequence}];}
export function accumulateCaption(rows:Caption[],event:VoiceEvent):Caption[]{
 if(event.type==="speech"){
  const key=event.providerItemId?event.speaker+":"+event.providerItemId:null;
  const exact=key?rows.findIndex(c=>c.providerItemId===event.providerItemId&&c.speaker===event.speaker):-1;
  if(event.state==="started"){
   if(exact>=0||!key&&lastPartial(rows,event.speaker)>=0)return rows;
   return append(rows,event,"","partial");
  }
  const last=key?exact:lastPartial(rows,event.speaker);
  return last<0?rows:rows.map((c,i)=>i===last?{...c,state:c.state==="completed"?"completed":"observed_end",...(event.state==="canceled"?{interrupted:true}:{})}:c);
 }
 if(event.type!=="transcript")return rows;
 const key=event.providerItemId?event.speaker+":"+event.providerItemId:null;
 let last=key?rows.findIndex(c=>c.providerItemId===event.providerItemId&&c.speaker===event.speaker):lastPartial(rows,event.speaker);
 if(key&&last<0){const possible=rows.map((c,i)=>({c,i})).filter(x=>x.c.speaker===event.speaker&&!x.c.providerItemId&&x.c.state!=="completed"&&!x.c.text);if(possible.length===1)last=possible[0].i;}
 if(!key&&last<0&&event.state==="completed"){
  const possible=rows.map((c,i)=>({c,i})).filter(x=>x.c.speaker===event.speaker&&x.c.state==="observed_end"&&(!x.c.text||event.text.startsWith(x.c.text)));
  if(possible.length===1)last=possible[0].i;
 }
 if(last>=0)return rows.map((c,i)=>i!==last?c:event.state==="completed"?{...c,...(event.providerItemId?{providerItemId:event.providerItemId}:{}),text:(event.text||c.text).slice(0,16000),state:"completed"}:c.state==="completed"?c:{...c,...(event.providerItemId?{providerItemId:event.providerItemId}:{}),text:(c.text+event.text).slice(0,16000)});
 if(!event.text.trim())return rows;
 return append(rows,event,event.text,event.state);
}
