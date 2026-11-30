import {createHash} from "node:crypto";
type Stage="pitch"|"improvement"|"verdict";
type Item={role:"agent"|"user";text:string;timestamp:number;providerItemId?:string;interrupted?:boolean};
type Boundary={stage:Stage;at:Date};
// The REST history uses Unix seconds. A second overlapping a server transition
// cannot establish the stage, so retain the turn without stage attribution.
export function planFinalHistory(connectionId:string,items:Item[],started:number,closed:number,boundaries:Boundary[]){
 if(!Number.isFinite(started)||!Number.isFinite(closed)||started<=0||closed<started||items.length>10000)throw Error("Invalid history envelope");
 const stages=[...boundaries].sort((a,b)=>a.at.getTime()-b.at.getTime());
 let previous=started;
 return items.map((i,index)=>{
  if(!Number.isFinite(i.timestamp)||i.timestamp<previous||i.timestamp>closed||!i.text.trim()||i.text.length>16000)throw Error("Invalid chronological history");
  previous=i.timestamp;
  const at=new Date(i.timestamp*1000),end=at.getTime()+(Number.isInteger(i.timestamp)?1000:1);
  const stage=stages.some(b=>b.at.getTime()>at.getTime()&&b.at.getTime()<end)?null:stages.filter(b=>b.at<=at).at(-1)?.stage??null;
  const id="history:"+createHash("sha256").update(JSON.stringify(i.providerItemId?[connectionId,i.providerItemId]:[connectionId,index,i.role,i.timestamp,i.text])).digest("hex");
  return {id,stage,at,speaker:i.role==="agent"?"boss" as const:"user" as const,text:i.text,index,providerItemId:i.providerItemId,interrupted:i.interrupted??false};
 });
}

export function isOpeningHistory(at:Date,activeStart:Date|null,providerStart:Date|null){if(!activeStart||!providerStart)return false;const t=at.getTime(),a=activeStart.getTime(),p=providerStart.getTime();return Number.isFinite(t)&&Number.isFinite(a)&&Number.isFinite(p)&&t>=p&&t+(t%1000===0?1000:1)<=a;}
export function captureUserTurns(items:Item[],providerStart:number,activeStart:number,boundary:number,observedCutoff=boundary+2){if(!Number.isFinite(providerStart)||!Number.isFinite(activeStart)||!Number.isFinite(boundary)||providerStart>activeStart||activeStart>boundary)return [];return items.filter(i=>i.role==="user"&&i.timestamp>=providerStart&&i.timestamp<=observedCutoff).slice(-10).map(i=>({text:i.text.slice(0,1000),opening:i.timestamp<activeStart,late:i.timestamp>boundary}));}
