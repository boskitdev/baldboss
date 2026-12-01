import { z } from "zod";

export const providerId=z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const text=z.string().min(1).max(16000);
export const agentSchema=z.object({id:providerId,name:z.string(),companionId:providerId,mode:z.string().optional(),useWebSearch:z.boolean().optional(),disableIdleTimeout:z.boolean().optional(),voiceId:z.string().nullable().optional(),language:z.string().nullable().optional()});
export const agentDetailSchema=agentSchema.extend({providerSettings:z.object({instructions:z.string().optional()}).passthrough().optional(),functions:z.array(providerId).optional()});
export const agentListSchema=z.union([z.array(agentSchema),z.object({items:z.array(agentSchema),totalCount:z.number().optional()})]);
export const connectionSchema=z.object({token:z.string().min(1).max(65536),connection:z.object({id:providerId})});
// Settlement-critical fields must parse strictly; transcript metadata is an independent, optional evidence channel.
const unixSeconds=z.union([z.number().finite().nonnegative().max(253402300799),z.iso.datetime({offset:true}).transform(v=>Date.parse(v)/1000)]);
export const sessionCoreSchema=z.object({id:providerId,status:z.enum(["pending","started","closed","failed"]),cost:z.number().finite().nonnegative().nullable().optional(),closedAt:unixSeconds.nullable().optional(),startedAt:unixSeconds.nullable().optional(),tags:z.record(z.string(),z.unknown()).nullable().optional()});

export const sessionSchema=sessionCoreSchema.extend({closeReason:z.unknown().optional(),conversation:z.unknown().optional()}).transform(({conversation,closeReason,...core}):z.infer<typeof sessionCoreSchema>&{conversation?:{items:HistoryTurn[];partial?:{invalidMessages:number;unsupported:number}};historyIssue?:"invalid_history"|"partial_history";closeReason?:string}=>{
 const history=parseConversation(conversation);
 return {...core,...(history?{conversation:history}:{}),historyIssue:conversation!=null&&!history?"invalid_history" as const:history?.partial?"partial_history" as const:undefined,...(typeof closeReason==="string"?{closeReason}:{})};
});
export function isSettled(s:z.infer<typeof sessionCoreSchema>){return s.status==="closed"&&typeof s.cost==="number"&&Number.isFinite(s.cost)&&s.cost>=0&&typeof s.closedAt==="number"&&s.closedAt>0;}
export function verifiedSettlement(s:z.infer<typeof sessionCoreSchema>,connectionId:string,sessionId:string){
 if(s.id!==connectionId||s.tags?.baldbossSession!==sessionId||!isSettled(s)||!s.closedAt||typeof s.cost!=="number")return null;
 const started=typeof s.startedAt==="number"&&s.startedAt>0?s.startedAt:null;
 if(started===null?s.cost!==0:s.closedAt<started)return null;
 return {startedAt:started,closedAt:s.closedAt,cost:s.cost};
}
export function sessionValidationFields(input:unknown){
 const parsed=sessionCoreSchema.safeParse(input);
 if(parsed.success)return [];
 const allowed=new Set(["id","status","cost","closedAt","startedAt","tags"]);
 return [...new Set(parsed.error.issues.map(i=>typeof i.path[0]==="string"&&allowed.has(i.path[0])?i.path[0]:"envelope"))];
}
export const researchSchema=z.object({claim:text,summary:text,sourceUrl:z.string().max(2048).nullable().optional(),sourceTitle:z.string().max(500).nullable().optional(),retrievedAt:z.iso.datetime({offset:true}).nullable().optional(),providerReference:providerId.nullable().optional(),rubricItemIds:z.array(z.uuid()).max(100).optional()});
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
export const assessmentSchema=z.object({phase:z.enum(["initial","final"]),items:z.array(assessmentItem).min(1).max(100),sessionTitle:z.string().max(100).optional()}).strict();
export function validateAssessment(input:unknown,rubric:RubricContext,evidenceIds:ReadonlySet<string>){
 const value=assessmentSchema.parse(input),weights=new Map(rubric.items.map(i=>[i.id,i.weightBps])),seen=new Set<string>();let coverage=0,weighted=0;
 for(const i of value.items){const w=weights.get(i.rubricItemId);if(w===undefined||seen.has(i.rubricItemId))throw Error("Unknown or duplicate rubric item");seen.add(i.rubricItemId);if(i.evidenceIds.some(id=>!evidenceIds.has(id)))throw Error("Foreign evidence reference");if(i.status==="scored"&&i.score!==null){coverage+=w;weighted+=w*i.score;}}
 return {assessment:value,coverageBps:coverage,score:coverage===10000?Math.round(weighted/100)/100:null,complete:seen.size===rubric.items.length&&coverage===10000};
}

// Session detail legacy flat items and current /items message objects are separate from tool events.
const historyTimestamp=z.union([z.number().finite().nonnegative().max(253402300799),z.number().finite().min(1000000000000).max(253402300799000).transform(v=>v/1000),z.iso.datetime({offset:true}).transform(v=>Date.parse(v)/1000)]);
const historyRole=z.enum(["user","agent","assistant","User","Agent","Assistant"]).transform(v=>v.toLowerCase()==="user"?"user" as const:"agent" as const);
const historyItemId=z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);
const historyMessage=z.object({role:historyRole,text:z.string().min(1).max(16000).refine(v=>v.trim().length>0),interrupted:z.boolean().nullish()});
const historyItem=z.object({type:z.string().nullish(),id:historyItemId.nullish(),itemId:historyItemId.nullish(),item_id:historyItemId.nullish(),timestamp:historyTimestamp,role:z.string().nullish(),text:z.string().nullish(),message:z.unknown().optional(),interrupted:z.boolean().nullish()}).passthrough();
const historyEnvelope=z.object({items:z.array(z.unknown()).max(10000),totalCount:z.number().int().nonnegative().optional(),filteredCount:z.number().int().nonnegative().optional(),pageIndex:z.number().int().nonnegative().optional(),pageSize:z.number().int().positive().optional()});
export type HistoryTurn={role:"agent"|"user";text:string;timestamp:number;providerItemId?:string;interrupted?:boolean};
export type HistoryResult={items:HistoryTurn[];unsupported:number;invalidMessages:number;toolEvents:number;controlEvents?:number};
export const historyPageSchema=historyEnvelope;
export function normalizeHistoryItems(values:unknown[]):HistoryResult{
 if(values.length>10000)throw Error("History limit exceeded");
 const result:HistoryResult={items:[],unsupported:0,invalidMessages:0,toolEvents:0,controlEvents:0};
 const seen=new Map<string,string>();
 for(const raw of values){
  // /items is a discriminated union. A tool record can include message:null or unrelated fields.
  const envelope=z.object({type:z.string().nullish(),timestamp:historyTimestamp}).passthrough().safeParse(raw);
  if(envelope.success&&/^(?:toolcall|tool_call|toolresult|tool_result|functioncall|function_call)$/i.test(envelope.data.type??"")){result.toolEvents++;continue;}
  const parsed=historyItem.safeParse(raw);
  if(!parsed.success){result.invalidMessages++;continue;}
  const x=parsed.data;const hasMessage=x.message!=null||x.role!=null||x.text!=null;
  if(!hasMessage){if(/tool|function/i.test(x.type??""))result.toolEvents++;else result.unsupported++;continue;}
  const rawMessage=x.message??{role:x.role,text:x.text,interrupted:x.interrupted??undefined};
  const control=z.object({role:z.string(),text:z.string().nullable().optional()}).safeParse(rawMessage);
  if(control.success&&control.data.role.toLowerCase()==="system"){result.controlEvents=(result.controlEvents??0)+1;continue;}
  const m=historyMessage.safeParse(rawMessage);
  if(!m.success){result.invalidMessages++;continue;}
  const providerItemId=x.id??x.itemId??x.item_id;
  const turn:HistoryTurn={role:m.data.role,text:m.data.text,timestamp:x.timestamp,...(providerItemId?{providerItemId}:{}),...(typeof m.data.interrupted==="boolean"?{interrupted:m.data.interrupted}:{})};
  if(providerItemId){const key=JSON.stringify(turn),old=seen.get(providerItemId);if(old!==undefined){if(old!==key)throw Error("Conflicting provider item ID");continue;}seen.set(providerItemId,key);}
  result.items.push(turn);
 }
 // Stable sort preserves source order for tied timestamps. Epoch milliseconds are normalized only in the explicit high-range representation.
 result.items.sort((a,b)=>a.timestamp-b.timestamp);
 return result;
}
export function parseConversation(value:unknown){
 const parsed=historyEnvelope.safeParse(value);if(!parsed.success)return null;
 try{const v=normalizeHistoryItems(parsed.data.items);if(v.invalidMessages||v.unsupported){if(!v.items.length)return null;return {items:v.items,partial:{invalidMessages:v.invalidMessages,unsupported:v.unsupported}};}return {items:v.items,partial:undefined};}catch{return null;}
}
