import {z} from "zod";
import {stagingActivated,STAGING_BOSS,approvedRegistryMapping} from "./execution-policy";
import {reservationPolicy} from "./admission";
import {acceptanceReservation,type Policy} from "./duration-policy";
import {INTEGRATION_ACTIVE_SECONDS} from "./meeting-clock";
export const CONTROLLED_TEST_CEILING=30000000n;
export const SMOKE_SECONDS=60,SMOKE_STOP_SECONDS=45;
export const SUPERVISED_RISK_REVISION="owner-2026-11-27-promotional-credits";
export function providerHardBoundVerified():boolean{return false;}
export function authorizedTestIdentity(clerkId:string,allowlist:string|undefined){return !!allowlist?.split(",").map(x=>x.trim()).filter(Boolean).includes(clerkId);}
export function controlledPolicy(raw:string|undefined){const p=reservationPolicy.parse(JSON.parse(raw??"null"));if(p.maxConcurrent!==1)throw Error("Controlled test concurrency must be one");return p;}
export const supervisedMode=z.enum(["smoke","evaluation"]);
export type SupervisedMode=z.infer<typeof supervisedMode>;
export const supervisedSchema=z.object({mode:supervisedMode,clerkId:z.string().min(1).max(200),bossId:z.uuid(),riskRevision:z.literal(SUPERVISED_RISK_REVISION),smokeAccepted:z.boolean(),fullEvaluationAuthorized:z.boolean().optional(),binding:z.object({configRevision:z.number().int().positive(),agentId:z.string().min(1).max(200),rubricVersionId:z.uuid()}).strict().optional()}).strict().refine(v=>v.mode==="smoke"||v.smokeAccepted||v.fullEvaluationAuthorized===true);
const rosterSchema=z.object({riskRevision:z.literal(SUPERVISED_RISK_REVISION),bindings:z.array(z.object({bossId:z.uuid(),configRevision:z.number().int().positive(),agentId:z.string().min(1).max(200),rubricVersionId:z.uuid()}).strict()).min(1).max(50)}).strict().refine(v=>new Set(v.bindings.map(b=>b.bossId)).size===v.bindings.length);
export function readSupervised(usage:unknown,clerkId?:string,bossId?:string){const state=usage as {supervisedTest?:unknown;supervisedRoster?:unknown}|null|undefined;if(state?.supervisedRoster!==undefined){const roster=rosterSchema.safeParse(state.supervisedRoster);if(!roster.success||!clerkId||!bossId)return null;const binding=roster.data.bindings.find(b=>b.bossId===bossId);if(!binding)return null;const v=supervisedSchema.safeParse({mode:"evaluation",clerkId,bossId,riskRevision:roster.data.riskRevision,smokeAccepted:false,fullEvaluationAuthorized:true,binding:{configRevision:binding.configRevision,agentId:binding.agentId,rubricVersionId:binding.rubricVersionId}});return v.success?v.data:null;}const v=supervisedSchema.safeParse(state?.supervisedTest);return v.success?v.data:null;}
export function authorizedLiveIdentity(usage:unknown,clerkId:string,allowlist:string|undefined){return authorizedTestIdentity(clerkId,allowlist)||((usage as {supervisedRoster?:unknown}|null)?.supervisedRoster!==undefined&&authorizedTestIdentity(clerkId,process.env.ADMIN_USER_IDS));}
export function supervisedAccess(usage:unknown,clerkId:string,bossId:string,allowlist:string|undefined){
 const p=readSupervised(usage,clerkId,bossId);return !!p&&(usage as {controlledTestEnabled?:boolean}).controlledTestEnabled===true&&p.clerkId===clerkId&&p.bossId===bossId&&authorizedLiveIdentity(usage,clerkId,allowlist);
}
export function supervisedReservation(mode:SupervisedMode,raw?:string){
 // Owner-approved intended operational limits, not a verified provider billing cap.
 // Conservative estimated reserve at USD .12/min, actual provider cost reconciled separately.
 const base=raw?controlledPolicy(raw):reservationPolicy.parse({minimumStartSeconds:60,finalizationReserveSeconds:15,reserveSeconds:240,costMicrousdPerSecond:2000,billingGranularitySeconds:1,maxConcurrent:1});
 if(mode==="smoke")return reservationPolicy.parse({...base,minimumStartSeconds:SMOKE_SECONDS,finalizationReserveSeconds:15,reserveSeconds:SMOKE_SECONDS,billingGranularitySeconds:Math.min(base.billingGranularitySeconds,60),maxConcurrent:1});
 return base;
}
export function activeReservation(mode:SupervisedMode,raw?:string,policy?:Policy){const base=supervisedReservation(mode,raw);return mode==="smoke"?reservationPolicy.parse({...base,minimumStartSeconds:INTEGRATION_ACTIVE_SECONDS,reserveSeconds:INTEGRATION_ACTIVE_SECONDS,finalizationReserveSeconds:15}):reservationPolicy.parse(policy?acceptanceReservation(policy,{...base,reserveSeconds:Math.min(base.reserveSeconds,225),minimumStartSeconds:Math.min(base.minimumStartSeconds,225)}):{...base,reserveSeconds:Math.min(base.reserveSeconds,225),minimumStartSeconds:Math.min(base.minimumStartSeconds,225)});}
export function reserveBudgetAvailable(budget:bigint,charged:bigint,reserved:bigint){const cap=budget<CONTROLLED_TEST_CEILING?budget:CONTROLLED_TEST_CEILING;return cap-charged-reserved;}
export function controlledInfrastructureReady(){return !!(process.env.NAPSTER_API&&process.env.BALDBOSS_TOOL_CALLBACK_SECRET&&process.env.QSTASH_TOKEN&&process.env.QSTASH_CURRENT_SIGNING_KEY&&process.env.QSTASH_NEXT_SIGNING_KEY&&process.env.BALDBOSS_DEADLINE_URL&&process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET);}
export function controlledReady(usage?:unknown,clerkId?:string,bossId?:string){const selected=readSupervised(usage,clerkId,bossId);return stagingActivated(usage)&&!!bossId&&(selected?.binding?approvedRegistryMapping(bossId,selected.binding.agentId):bossId===STAGING_BOSS)&&controlledInfrastructureReady()&&!!clerkId&&!!bossId&&supervisedAccess(usage,clerkId,bossId,process.env.BALDBOSS_TEST_CLERK_IDS);}
export function supervisedSnapshotAllowed(snapshot:unknown,usage:unknown,clerkId:string,bossId:string,allowlist:string|undefined){
 const pinned=(snapshot as {supervisedMode?:unknown;supervisedRiskRevision?:unknown});const current=readSupervised(usage,clerkId,bossId);
 const b=(snapshot as {boss?:{configRevision?:number;agentId?:string};rubric?:{id?:string}});const bind=current?.binding;if(bind&&(!approvedRegistryMapping(bossId,bind.agentId)||b.boss?.configRevision!==bind.configRevision||b.boss?.agentId!==bind.agentId||b.rubric?.id!==bind.rubricVersionId))return false;
 return supervisedAccess(usage,clerkId,bossId,allowlist)&&pinned.supervisedMode===current?.mode&&pinned.supervisedRiskRevision===SUPERVISED_RISK_REVISION;
}
export function isSmoke(snapshot:unknown){return (snapshot as {supervisedMode?:unknown})?.supervisedMode==="smoke";}

export function authorizedRegistryRevision(usage:unknown,b:{id:string;configRevision:number;napsterAgentId:string;rubricVersionId:string|null},clerkId?:string){const p=readSupervised(usage,clerkId,b.id),binding=p?.binding;return !!binding&&p.bossId===b.id&&approvedRegistryMapping(b.id,b.napsterAgentId)&&binding.configRevision===b.configRevision&&binding.agentId===b.napsterAgentId&&binding.rubricVersionId===b.rubricVersionId;}
