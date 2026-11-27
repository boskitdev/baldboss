import { z } from "zod";
export const providerId=z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const text=z.string().min(1).max(16000);
export const agentSchema=z.object({id:providerId,name:z.string(),companionId:providerId,mode:z.string().optional(),useWebSearch:z.boolean().optional(),disableIdleTimeout:z.boolean().optional(),voiceId:z.string().nullable().optional()});
export const agentDetailSchema=agentSchema.extend({providerSettings:z.object({instructions:z.string().optional()}).passthrough().optional(),functions:z.array(providerId).optional()});
export const agentListSchema=z.union([z.array(agentSchema),z.object({items:z.array(agentSchema),totalCount:z.number().optional()})]);
export const connectionSchema=z.object({token:z.string().min(1).max(65536),connection:z.object({id:providerId})});
const unixSeconds=z.union([z.number().int().nonnegative(),z.iso.datetime({offset:true}).transform(v=>Math.floor(Date.parse(v)/1000))]);
export const sessionSchema=z.object({id:providerId,status:z.enum(["pending","started","closed","failed"]),cost:z.number().finite().nonnegative().nullable().optional(),closedAt:unixSeconds.nullable().optional(),startedAt:unixSeconds.nullable().optional(),tags:z.record(z.string(),z.unknown()).nullable().optional(),closeReason:z.string().nullable().optional(),conversation:z.object({items:z.array(z.object({role:z.enum(["agent","user"]),text:z.string(),timestamp:z.number()}))}).optional()});
export function isSettled(s:z.infer<typeof sessionSchema>){return s.status==="closed"&&typeof s.cost==="number"&&typeof s.closedAt==="number"&&s.closedAt>0;}
export const researchSchema=z.object({claim:text,summary:text,sourceUrl:z.string().max(2048).nullable().optional(),sourceTitle:z.string().max(500).nullable().optional(),retrievedAt:z.iso.datetime().nullable().optional(),providerReference:providerId.nullable().optional()});
export function normalizeResearch(value:unknown){
 const x=researchSchema.parse(value);let sourceUrl:string|null=null;
 if(x.sourceUrl){try{const u=new URL(x.sourceUrl);if(["https:","http:"].includes(u.protocol)&&!u.username&&!u.password)sourceUrl=u.href;}catch{}}
 return {...x,sourceUrl,sourceTitle:x.sourceTitle??null,retrievedAt:x.retrievedAt??null,verificationStatus:sourceUrl?"unverified_source":"missing_source" as const};
}
export const rubricSchema=z.object({id:z.uuid(),name:text,evaluationInstructions:text,items:z.array(z.object({id:z.uuid(),criterionId:z.uuid(),criterionVersionId:z.uuid(),name:text,weightBps:z.number().int().min(1).max(10000),evaluationInstructions:text,researchInstructions:text,requiredContext:z.unknown(),scoringBands:z.unknown(),evidencePolicy:z.unknown()})).min(1).max(100)}).superRefine((r,ctx)=>{
 if(r.items.reduce((n,i)=>n+i.weightBps,0)!==10000||new Set(r.items.map(i=>i.id)).size!==r.items.length||new Set(r.items.map(i=>i.criterionId)).size!==r.items.length)ctx.addIssue({code:"custom",message:"Invalid rubric membership or weights"});
});
export type RubricContext=z.infer<typeof rubricSchema>;
export const assessmentItem=z.object({rubricItemId:z.uuid(),status:z.enum(["scored","unknown","insufficient_evidence","not_applicable"]),score:z.number().finite().min(0).max(100).nullable(),rationale:text,evidenceIds:z.array(z.uuid()).max(100)}).strict().refine(x=>x.status==="scored"?x.score!==null:x.score===null,"Score/status mismatch");
export const assessmentSchema=z.object({phase:z.enum(["initial","final"]),items:z.array(assessmentItem).min(1).max(100)}).strict();
export function validateAssessment(input:unknown,rubric:RubricContext,evidenceIds:ReadonlySet<string>){
 const value=assessmentSchema.parse(input),weights=new Map(rubric.items.map(i=>[i.id,i.weightBps])),seen=new Set<string>();let coverage=0,weighted=0;
 for(const i of value.items){const w=weights.get(i.rubricItemId);if(w===undefined||seen.has(i.rubricItemId))throw Error("Unknown or duplicate rubric item");seen.add(i.rubricItemId);if(i.evidenceIds.some(id=>!evidenceIds.has(id)))throw Error("Foreign evidence reference");if(i.status==="scored"&&i.score!==null){coverage+=w;weighted+=w*i.score;}}
 return {assessment:value,coverageBps:coverage,score:coverage===10000?Math.round(weighted/100)/100:null,complete:seen.size===rubric.items.length&&coverage===10000};
}
