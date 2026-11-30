import {z} from "zod";
import {endingPolicySchema} from "./ending-policy";
import {stagePlanSchema} from "./stage-plan";
export const usageDefaults={freeLifetimeSeconds:600,maxConcurrentSessionsPerUser:1,maxConcurrentSessionsGlobal:3} as const;
const seconds=z.number().int().min(1).max(600);
const fields=z.object({pitchSeconds:seconds,improvementSeconds:seconds,verdictSeconds:seconds,assessmentTargetSeconds:seconds,assessmentHardTimeoutSeconds:seconds,pitchExtensionSeconds:seconds,pitchMaxExtensions:z.number().int().min(0).max(3),pitchWarningSeconds:seconds,optionalTimeStrategy:z.enum(["flexible","protected_extension_challenge"]).optional(),pitchCaptureSeconds:z.number().int().min(15).max(60).optional(),extensionOfferSeconds:z.number().int().min(10).max(30).optional(),extensionDecisionSeconds:z.number().int().min(10).max(30).optional(),reconnectGraceSeconds:seconds,allowVoiceDraftChanges:z.boolean().optional(),stagePlan:stagePlanSchema.optional(),endingPolicy:endingPolicySchema.optional()}).strict();
export const meetingOverride=fields.partial().refine(v=>v.assessmentTargetSeconds===undefined||v.assessmentHardTimeoutSeconds===undefined||v.assessmentTargetSeconds<=v.assessmentHardTimeoutSeconds,"Assessment target exceeds hard timeout");
export const meetingPolicySchema=fields.refine(v=>v.assessmentTargetSeconds<=v.assessmentHardTimeoutSeconds,"Assessment target exceeds hard timeout");
export function resolveMeetingPolicy(global:unknown,override:unknown){return meetingPolicySchema.parse({...meetingPolicySchema.parse(global),...meetingOverride.parse(override??{})});}
