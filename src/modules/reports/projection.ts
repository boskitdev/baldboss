import {z} from "zod";
const str=z.string().max(16000),score=z.number().finite().min(0).max(100).nullable();
const proposal=z.object({summary:str,fields:z.record(z.string(),str)});
const assessment=z.object({score,coverageBps:z.number().int().min(0).max(10000),items:z.array(z.object({rubricItemId:z.string(),status:z.string(),score,rationale:str})),priority:z.array(z.string()).optional()});
const reportSchema=z.object({boss:z.object({name:str}),rubric:z.object({name:str,items:z.array(z.object({id:z.string(),name:str,weightBps:z.number().int()}))}),original:proposal.nullable(),revised:proposal.nullable(),initial:assessment.nullable(),final:assessment.nullable(),comparison:z.object({delta:z.number().nullable()}).nullable(),verdict:z.string().nullable(),contributions:z.array(z.object({field:str,before:str.nullable(),after:str.nullable(),origin:z.string(),kind:z.string()})),research:z.array(z.object({claim:str,summary:str,sourceUrl:z.string().nullable(),sourceTitle:z.string().nullable(),verificationStatus:z.string()})),methodology:str});
export function safeSourceUrl(value:string|null){try{const u=new URL(value??"");return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function projectReport(raw:unknown,status:"complete"|"partial"){
 const r=reportSchema.parse(raw);
 const criteria=r.rubric.items.map(i=>{const a=r.initial?.items.find(x=>x.rubricItemId===i.id),b=r.final?.items.find(x=>x.rubricItemId===i.id);return {name:i.name,weightBps:i.weightBps,initial:a?{score:a.score,status:a.status,rationale:a.rationale}:null,final:b?{score:b.score,status:b.status,rationale:b.rationale}:null,delta:a?.score!=null&&b?.score!=null?Math.round((b.score-a.score)*100)/100:null};});
 const final=r.final??r.initial;
 return {bossName:r.boss.name,rubricName:r.rubric.name,status,original:r.original,revised:r.revised,initial:r.initial?{score:r.initial.score,coverageBps:r.initial.coverageBps}:null,final:r.final?{score:r.final.score,coverageBps:r.final.coverageBps}:null,delta:r.comparison?.delta??null,verdict:r.verdict,criteria,contributions:r.contributions,research:r.research.map(e=>({...e,sourceUrl:safeSourceUrl(e.sourceUrl)})),priorities:(final?.priority??[]).flatMap(id=>{const criterion=r.rubric.items.find(x=>x.id===id),item=final?.items.find(x=>x.rubricItemId===id);return criterion&&item?[{criterion:criterion.name,rationale:item.rationale}]:[];}),methodology:r.methodology};
}
export type ReportProjection=ReturnType<typeof projectReport>;
