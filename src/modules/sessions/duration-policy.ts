import type {ReservationPolicy} from "./admission";
import {SETUP_SECONDS,OUTER_RESERVE_SECONDS} from "./meeting-clock";
type Policy={pitchSeconds:number;improvementSeconds:number;verdictSeconds:number;assessmentTargetSeconds:number;assessmentHardTimeoutSeconds:number;pitchExtensionSeconds:number;pitchMaxExtensions:number;pitchWarningSeconds?:number;endingPolicy?:{decisionSeconds:number;enabled:boolean;challengesEnabled?:boolean;maxAdditionalSeconds:number;challengeSeconds?:number;maxChallenges?:number}};
export function effectiveDuration(p:Policy,platform:ReservationPolicy){
 const target=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentTargetSeconds;
 const hard=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds;
 const decision=p.endingPolicy?.enabled?p.endingPolicy.decisionSeconds:0;
 const required=hard+decision+platform.finalizationReserveSeconds;
 const extensionDecisionSeconds=25; // existing 10s spoken offer and 15s reserved decision window
 const earliestOffer=Math.max(0,p.pitchSeconds-(p.pitchWarningSeconds??10)-1.5);
 const pitchExtensionRequired=earliestOffer+extensionDecisionSeconds+p.pitchExtensionSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds+decision+platform.finalizationReserveSeconds;
 const challengeEnabled=!!p.endingPolicy?.enabled&&!!p.endingPolicy.challengesEnabled&&(p.endingPolicy.maxChallenges??1)>0;
 const challengeLatestAt=challengeEnabled&&p.endingPolicy?.challengeSeconds!==undefined?platform.reserveSeconds-(p.endingPolicy.challengeSeconds+decision+platform.finalizationReserveSeconds+p.verdictSeconds+1):null;
 return {target,protectedStageSeconds:hard,decisionSeconds:decision,finalizationReserveSeconds:platform.finalizationReserveSeconds,requiredActiveSeconds:required,activeMaximum:platform.reserveSeconds,setupSeconds:SETUP_SECONDS,outerReserveSeconds:OUTER_RESERVE_SECONDS,extensionDecisionSeconds,pitchExtensionRequired,pitchExtensionPossible:p.pitchMaxExtensions>0&&pitchExtensionRequired<=platform.reserveSeconds,challengeLatestAt,challengePossibleAtTarget:challengeLatestAt!==null&&target<=challengeLatestAt,optionalPitchSeconds:p.pitchExtensionSeconds*p.pitchMaxExtensions,optionalChallengeSeconds:p.endingPolicy?.enabled&&p.endingPolicy.challengesEnabled?p.endingPolicy.maxAdditionalSeconds:0,compatible:required<=platform.reserveSeconds};
}
export function assertDurationCompatible(p:Policy,platform:ReservationPolicy){
 const d=effectiveDuration(p,platform);if(!d.compatible)throw Error("Boss duration exceeds protected platform allowance");return d;
}
