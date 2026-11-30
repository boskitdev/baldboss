import { z } from "zod";
import { assessmentSchema, rubricSchema, type RubricContext } from "@/integrations/napster/contracts";
const label=z.string().trim().min(1).max(16000);
export const proposalSchema=z.object({summary:label,fields:z.record(z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).refine(k=>!["__proto__","constructor","prototype"].includes(k)),label)}).strict();
export const scoreValue=z.number().finite().min(0).max(100).refine(n=>Math.abs(n*100-Math.round(n*100))<1e-7,"Maximum two decimal places");
const band=z.object({min:scoreValue,max:scoreValue,code:z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/)}).strict();
export const verdictRulesSchema=z.object({coverageRequiredBps:z.number().int().min(1).max(10000),unknownPolicy:z.enum(["withhold-total","exclude-unscored"]),notApplicablePolicy:z.enum(["withhold-total","exclude-unscored"]),bands:z.array(band).min(1).max(20)}).strict().superRefine((v,c)=>{
 let next=0;for(const b of [...v.bands].sort((a,b)=>a.min-b.min)){if(Math.round(b.min*100)!==next||b.max<b.min)c.addIssue({code:"custom",message:"Verdict bands must cover 0–100 without gaps or overlap"});next=Math.round(b.max*100)+1;}if(next!==10001)c.addIssue({code:"custom",message:"Verdict bands must end at 100"});
});
export const improvementSchema=z.object({method:z.literal("prioritize-high-weight-weaknesses"),maxPriorityImprovements:z.number().int().min(1).max(20)}).strict();
export const reportConfigSchema=z.object({compareSameCriteriaOnly:z.literal(true),includeCoverage:z.literal(true),includeSources:z.boolean(),includeContributions:z.boolean()}).strict();
export const runtimeRubricSchema=rubricSchema.and(z.object({verdictRules:verdictRulesSchema,improvementStrategy:improvementSchema,reportConfig:reportConfigSchema}));
export type RuntimeRubric=z.infer<typeof runtimeRubricSchema>;
export type Evaluation=ReturnType<typeof evaluate>;
export function evaluate(input:unknown,rubric:RuntimeRubric,evidence:ReadonlySet<string>){
 const value=assessmentSchema.parse(input),items=new Map(rubric.items.map(i=>[i.id,i])),seen=new Map<string,typeof value.items[number]>();let weighted=0,coverageBps=0;
 for(const v of value.items){const i=items.get(v.rubricItemId);if(!i||seen.has(v.rubricItemId))throw Error("Invalid rubric membership");if(v.evidenceIds.some(id=>!evidence.has(id))||new Set(v.evidenceIds).size!==v.evidenceIds.length)throw Error("Invalid evidence reference");
 const policy=z.object({allowUnknown:z.boolean().optional(),allowNotApplicable:z.boolean().optional()}).parse(i.evidencePolicy);
 if(v.status==="unknown"&&policy.allowUnknown===false||v.status==="not_applicable"&&policy.allowNotApplicable===false)throw Error("Criterion status disallowed");
 if(v.score!==null){scoreValue.parse(v.score);coverageBps+=i.weightBps;weighted+=Math.round(v.score*100)*i.weightBps;}seen.set(v.rubricItemId,v);}
 const results=rubric.items.map(i=>seen.get(i.id)??{rubricItemId:i.id,status:"insufficient_evidence" as const,score:null,rationale:"No assessment result received.",evidenceIds:[]});
 const provisionalScore=coverageBps>0?Math.round(weighted/coverageBps)/100:null;
 const official=coverageBps>=rubric.verdictRules.coverageRequiredBps&&results.every(i=>i.score!==null||(i.status==="not_applicable"?rubric.verdictRules.notApplicablePolicy:rubric.verdictRules.unknownPolicy)==="exclude-unscored");
 const score=official?provisionalScore:null;
 const verdict=score===null?null:rubric.verdictRules.bands.find(b=>score>=b.min&&score<=b.max)?.code??null;
 const priority=improvementPriorities(rubric,results);
 return {rubricVersionId:rubric.id,phase:value.phase,items:results,coverageBps,score,provisionalScore,weights:Object.fromEntries(rubric.items.map(i=>[i.id,i.weightBps])),verdict,priority,status:score===null?"partial" as const:"complete" as const};
}
export function compareEvaluations(a:Evaluation,b:Evaluation){
 if(a.rubricVersionId!==b.rubricVersionId||a.phase!=="initial"||b.phase!=="final")throw Error("Incompatible assessments");
 const m=new Map(a.items.map(i=>[i.rubricItemId,i.score]));
 const items=b.items.map(i=>({rubricItemId:i.rubricItemId,delta:i.score!==null&&m.get(i.rubricItemId)!=null?Math.round((i.score-m.get(i.rubricItemId)!)*100)/100:null}));
 const comparable=compareScoredCriteria(a.items,b.items,a.weights??b.weights??{});return {items,delta:comparable.delta,comparableCoverageBps:comparable.coverageBps};
}
export function applyAcceptedChanges(original:z.infer<typeof proposalSchema>,changes:{fieldKey:string;beforeValue:unknown;afterValue:unknown}[]){
 const copy=proposalSchema.parse(original);for(const c of changes){const key=c.fieldKey;const current=key==="summary"?copy.summary:copy.fields[key]??null;if(current!==c.beforeValue)throw Error("Stale contribution");const after=label.parse(c.afterValue);if(key==="summary")copy.summary=after;else copy.fields[key]=after;}return proposalSchema.parse(copy);
}
export function rubricForEvaluation(rubric:RubricContext,config:unknown){return runtimeRubricSchema.parse({...rubric,...z.object({verdictRules:verdictRulesSchema,improvementStrategy:improvementSchema,reportConfig:reportConfigSchema}).parse(config)});}

export function improvementPriorities(rubric:RuntimeRubric,results:{rubricItemId:string;score:number|null;status:string}[]){const weights=new Map(rubric.items.map(i=>[i.id,i.weightBps]));const urgency=(i:typeof results[number])=>(weights.get(i.rubricItemId)??0)*(i.score===null?0.75:(100-i.score)/100);return results.filter(i=>i.status!=="not_applicable"&&weights.has(i.rubricItemId)).sort((a,b)=>urgency(b)-urgency(a)).slice(0,rubric.improvementStrategy.maxPriorityImprovements).map(i=>i.rubricItemId);}

// Unknown scores are excluded, never zero. Round only after weighted aggregation.
export function weightedAvailable(items:readonly {rubricItemId:string;score:number|null}[],weights:Readonly<Record<string,number>>){let total=0,coverageBps=0;for(const i of items){const w=weights[i.rubricItemId]??0;if(i.score!==null&&Number.isFinite(i.score)&&w>0){total+=Math.round(i.score*100)*w;coverageBps+=w;}}return {score:coverageBps?Math.round(total/coverageBps)/100:null,coverageBps};}
export function compareScoredCriteria(a:readonly {rubricItemId:string;score:number|null}[],b:readonly {rubricItemId:string;score:number|null}[],weights:Readonly<Record<string,number>>){const prior=new Map(a.map(i=>[i.rubricItemId,i.score]));let weighted=0,coverageBps=0;for(const i of b){const p=prior.get(i.rubricItemId),w=weights[i.rubricItemId]??0;if(i.score!==null&&p!=null&&w>0){weighted+=(Math.round(i.score*100)-Math.round(p*100))*w;coverageBps+=w;}}return {delta:coverageBps?Math.round(weighted/coverageBps)/100:null,coverageBps};}
