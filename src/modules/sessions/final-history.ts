import {createHash} from "node:crypto";
type Stage="pitch"|"improvement"|"verdict";
type Item={role:"agent"|"user";text:string;timestamp:number};
type Boundary={stage:Stage;at:Date};
// The REST history uses Unix seconds. A second overlapping a server transition
// cannot establish the stage, so retain the turn without stage attribution.
export function planFinalHistory(connectionId:string,items:Item[],started:number,closed:number,boundaries:Boundary[]){
 if(!Number.isSafeInteger(started)||!Number.isSafeInteger(closed)||started<=0||closed<started||items.length>10000)throw Error("Invalid history envelope");
 const stages=[...boundaries].sort((a,b)=>a.at.getTime()-b.at.getTime());
 let previous=started;
 return items.map((i,index)=>{
  if(!Number.isFinite(i.timestamp)||i.timestamp<previous||i.timestamp>closed||!i.text.trim()||i.text.length>16000)throw Error("Invalid chronological history");
  previous=i.timestamp;
  const at=new Date(i.timestamp*1000),end=at.getTime()+(Number.isInteger(i.timestamp)?1000:1);
  const stage=stages.some(b=>b.at.getTime()>at.getTime()&&b.at.getTime()<end)?null:stages.filter(b=>b.at<=at).at(-1)?.stage??null;
  const id="history:"+createHash("sha256").update(JSON.stringify([connectionId,index,i.role,i.timestamp,i.text])).digest("hex");
  return {id,stage,at,speaker:i.role==="agent"?"boss" as const:"user" as const,text:i.text,index};
 });
}
