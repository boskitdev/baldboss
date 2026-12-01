import { z } from "zod";
import { assessmentSchema,normalizeResearch,researchSchema,validateAssessment,type RubricContext } from "./contracts";
const text=z.string().min(1).max(16000),ids=z.array(z.uuid()).max(100);
const noArgs=z.object({}).strict();
const legacyTransition=z.object({reason:text,proposal:z.object({summary:text,fields:z.record(z.string(),text)}).strict().optional()}).strict();
export const providerStageTransition=z.object({reason:z.string().trim().min(1).max(1000),proposalSummary:z.string().trim().min(1).max(4000)}).strict();
export const flatTransition=z.object({reason:text,proposalSummary:text,proposalFields:z.array(z.object({key:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).refine(k=>!["__proto__","constructor","prototype"].includes(k)),value:text}).strict()).max(12).optional()}).strict().refine(v=>new Set((v.proposalFields??[]).map(f=>f.key)).size===(v.proposalFields??[]).length,"Duplicate proposal field");
export const stageTransitionSchema=z.union([legacyTransition,flatTransition]).transform(v=>"proposalSummary" in v?{reason:v.reason,proposal:{summary:v.proposalSummary,fields:Object.fromEntries((v.proposalFields??[]).map(f=>[f.key,f.value]))}}:v);
export const toolRegistry={
 get_session_state:noArgs,get_evaluation_rubric:noArgs,set_session_title:z.object({title:z.string().trim().min(3).max(100).refine(v=>!/[\r\n\x00-\x1f]/.test(v),"Single line title required")}).strict(),
 update_context:z.object({key:z.string().min(1).max(140),value:text,state:z.enum(["missing","collected","researching","unknown","not_applicable"]).optional()}).strict(),
 record_evidence:researchSchema.strict(),
 request_stage_transition:stageTransitionSchema,
 request_stage_extension:z.object({reason:text}).strict(),
 submit_assessment:assessmentSchema,
 propose_change:z.object({fieldKey:z.string().min(1).max(100),before:text.nullable(),after:text,rubricItemIds:ids}).strict(),
 resolve_change:z.object({contributionId:z.uuid(),decision:z.enum(["accepted","rejected"]),utterance:z.string().trim().min(1).max(500).optional()}).strict(),
 finalize_review:z.object({action:z.enum(["read","finish","challenge","resolve","reassess"]).optional(),utterance:z.string().trim().min(1).max(500).optional(),reason:z.string().trim().min(3).max(1000).optional(),rubricItemIds:ids.optional()}).strict(),focus_review_panel:z.object({rubricItemId:z.uuid()}).strict()
} as const;
export function parseTool(name:string,args:unknown){
 if(!Object.hasOwn(toolRegistry,name))throw Error("Unsupported tool");
 return toolRegistry[name as keyof typeof toolRegistry].parse(args);
}
// Non-persisting feasibility only. Browser-originated callbacks are never authorized mutations.
export function dispatchFeasibilityTool(name:string,args:unknown,context:{rubric:RubricContext;stage:string;evidenceIds:ReadonlySet<string>}){
 const parsed=parseTool(name,args);
 switch(name){
 case "get_session_state":return {stage:context.stage,experimental:true};
 case "get_evaluation_rubric":return context.rubric;
 case "submit_assessment":return validateAssessment(parsed,context.rubric,context.evidenceIds);
 case "record_evidence":return normalizeResearch(parsed);
 default:throw Error("Tool not enabled during feasibility");
 }
}
