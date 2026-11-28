import type {ReservationPolicy} from "./admission";
import {SETUP_SECONDS,OUTER_RESERVE_SECONDS} from "./meeting-clock";
type Policy={pitchSeconds:number;improvementSeconds:number;verdictSeconds:number;assessmentTargetSeconds:number;assessmentHardTimeoutSeconds:number;pitchExtensionSeconds:number;pitchMaxExtensions:number;endingPolicy?:{decisionSeconds:number;enabled:boolean;challengesEnabled?:boolean;maxAdditionalSeconds:number}};
export function effectiveDuration(p:Policy,platform:ReservationPolicy){
 const target=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentTargetSeconds;
 const hard=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds;
 const decision=p.endingPolicy?.enabled?p.endingPolicy.decisionSeconds:0;
 const required=hard+decision+platform.finalizationReserveSeconds;
 return {target,protectedStageSeconds:hard,decisionSeconds:decision,finalizationReserveSeconds:platform.finalizationReserveSeconds,requiredActiveSeconds:required,activeMaximum:platform.reserveSeconds,setupSeconds:SETUP_SECONDS,outerReserveSeconds:OUTER_RESERVE_SECONDS,optionalPitchSeconds:p.pitchExtensionSeconds*p.pitchMaxExtensions,optionalChallengeSeconds:p.endingPolicy?.enabled&&p.endingPolicy.challengesEnabled?p.endingPolicy.maxAdditionalSeconds:0,compatible:required<=platform.reserveSeconds};
}
export function assertDurationCompatible(p:Policy,platform:ReservationPolicy){
 const d=effectiveDuration(p,platform);if(!d.compatible)throw Error("Boss duration exceeds protected platform allowance");return d;
}
