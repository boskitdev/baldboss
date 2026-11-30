import {z} from "zod";
import {providerId,agentDetailSchema} from "@/integrations/napster/contracts";
import {resolveStagePlan} from "@/config/stage-plan";
import {defaultEndingPolicy} from "@/config/ending-policy";
import {resolveMeetingPolicy} from "@/config/policies";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
export type BossConfiguration={id:string;displayName:string;configRevision:number;napsterAgentId:string;avatarRef:string|null;personaInstructions:string;researchConfig:unknown;meetingPolicyOverride:unknown;rubricVersionId:string|null};
export function inspectAgent(boss:{napsterAgentId:string;avatarRef:string|null;personaInstructions:string;researchConfig:{enabled:boolean}},raw:unknown){
 const a=agentDetailSchema.parse(raw);
 if(a.id!==boss.napsterAgentId||boss.avatarRef&&boss.avatarRef!==a.companionId)throw Error("Provider mapping mismatch");
 const matches=a.providerSettings?.instructions===boss.personaInstructions&&a.useWebSearch===boss.researchConfig.enabled&&a.mode==="conversation"&&a.disableIdleTimeout===false&&!!a.voiceId;
 return {avatarRef:a.companionId,researchConfig:{enabled:boss.researchConfig.enabled,providerSearchEnabled:a.useWebSearch??null,verifiedMapping:true,syncStatus:matches?"matched":"not-synchronized",providerVoiceId:a.voiceId??null,providerMode:a.mode??null,...(a.language?{providerLanguage:a.language}:{}),...(a.providerSettings?.turnDetection?{providerTurnDetection:a.providerSettings.turnDetection}:{}),...(a.providerSettings?.noiseReduction?{providerNoiseReduction:a.providerSettings.noiseReduction}:{})}};
}
export function buildBossSnapshot(b:BossConfiguration,rubric:unknown,globalMeeting:unknown){
 const pinned=runtimeRubricSchema.parse(rubric);if(pinned.id!==b.rubricVersionId)throw Error("Assigned rubric mismatch");
 const research=z.object({enabled:z.boolean(),providerVoiceId:z.string().nullable().optional()}).passthrough().parse(b.researchConfig);
 const {stagePlan:configuredStages,...resolved}=resolveMeetingPolicy(globalMeeting,b.meetingPolicyOverride);const meetingPolicy={...resolved,endingPolicy:resolved.endingPolicy??defaultEndingPolicy};const stagePlan=resolveStagePlan(configuredStages,pinned.items,true);
 return {stagePlan,boss:{id:z.uuid().parse(b.id),name:z.string().min(1).parse(b.displayName),configRevision:z.number().int().positive().parse(b.configRevision),agentId:providerId.parse(b.napsterAgentId),avatarRef:b.avatarRef,voiceId:research.providerVoiceId??null,persona:z.string().min(1).parse(b.personaInstructions),research},rubric:pinned,meetingPolicy};
}
export function getPinnedAgentId(snapshot:unknown){return z.object({boss:z.object({agentId:providerId})}).parse(snapshot).boss.agentId;}
export function getPinnedBossName(snapshot:unknown){const value=z.object({boss:z.object({name:z.string().min(1)})}).safeParse(snapshot);return value.success?value.data.boss.name:"Boss";}
