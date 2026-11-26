import {z} from "zod";
import {slugSchema} from "@/common/validation/slug.schema";
import {scoreValue,verdictRulesSchema,improvementSchema,reportConfigSchema} from "@/modules/evaluation/engine";
import {providerId} from "@/integrations/napster/contracts";
const label=z.string().trim().min(1).max(16000),name=z.string().trim().min(1).max(150);
const root=z.object({slug:slugSchema,name,description:label});
const context=z.object({key:z.string().regex(/^[a-z0-9_-]{1,80}$/),label:name,question:label,essential:z.boolean(),applicability:label}).strict();
export const criterionInput=root.extend({evaluationInstructions:label,researchInstructions:label,requiredContext:z.array(context).max(100),scoringBands:z.array(z.object({min:scoreValue,max:scoreValue,description:label}).strict()).min(1).max(20),evidencePolicy:z.object({allowUnknown:z.boolean(),allowNotApplicable:z.boolean(),requireRationale:z.literal(true),requireSourceForExternalClaim:z.boolean(),noFabricatedSources:z.literal(true)}).strict()}).strict().superRefine((v,c)=>{
 if(new Set(v.requiredContext.map(x=>x.key)).size!==v.requiredContext.length)c.addIssue({code:"custom",message:"Duplicate context key"});
 let end=-1;for(const b of [...v.scoringBands].sort((a,b)=>a.min-b.min)){if(b.min<=end||b.max<b.min)c.addIssue({code:"custom",message:"Overlapping or invalid scoring bands"});end=b.max;}
});
export const rubricInput=root.extend({evaluationInstructions:label,improvementStrategy:improvementSchema,verdictRules:verdictRulesSchema,reportConfig:reportConfigSchema,items:z.array(z.object({criterionVersionId:z.uuid(),weightBps:z.number().int().min(1).max(10000),groupName:z.string().max(100).nullable().optional()}).strict()).min(1).max(100)}).strict().refine(v=>v.items.reduce((n,i)=>n+i.weightBps,0)===10000&&new Set(v.items.map(i=>i.criterionVersionId)).size===v.items.length,"Weights must total 10000 and versions must be unique");
const seconds=z.number().int().min(1).max(600);
export const meetingOverride=z.object({pitchSeconds:seconds,improvementSeconds:seconds,verdictSeconds:seconds,assessmentTargetSeconds:seconds,assessmentHardTimeoutSeconds:seconds,pitchExtensionSeconds:seconds,pitchMaxExtensions:z.number().int().min(0).max(3),pitchWarningSeconds:seconds,reconnectGraceSeconds:seconds}).partial().strict().refine(v=>!v.assessmentTargetSeconds||!v.assessmentHardTimeoutSeconds||v.assessmentTargetSeconds<=v.assessmentHardTimeoutSeconds,"Assessment target exceeds hard timeout");
export const bossInput=z.object({slug:slugSchema,displayName:name,description:label,specialization:name,napsterAgentId:providerId,avatarRef:z.string().max(200).nullable(),personaInstructions:label,rubricVersionId:z.uuid(),researchConfig:z.object({enabled:z.boolean()}).strict(),meetingPolicyOverride:meetingOverride}).strict();
