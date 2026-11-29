import type {ReservationPolicy} from "./admission";
import {SETUP_SECONDS,OUTER_RESERVE_SECONDS} from "./meeting-clock";
export type Policy={pitchSeconds:number;improvementSeconds:number;verdictSeconds:number;assessmentTargetSeconds:number;assessmentHardTimeoutSeconds:number;pitchExtensionSeconds:number;pitchMaxExtensions:number;pitchWarningSeconds?:number;endingPolicy?:{decisionSeconds:number;enabled:boolean;protectOneChallenge?:boolean;challengesEnabled?:boolean;maxAdditionalSeconds:number;challengeSeconds?:number;maxChallenges?:number}};
export function effectiveDuration(p:Policy,platform:ReservationPolicy){
 const target=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentTargetSeconds;
 const hard=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds;
 const decision=p.endingPolicy?.enabled?p.endingPolicy.decisionSeconds:0;
 const required=hard+decision+platform.finalizationReserveSeconds;
 // Divide only spare protected seconds, leaving two seconds for scheduler jitter.
 const conversationalGraceSeconds=Math.max(0,Math.min(6,Math.floor((platform.reserveSeconds-required-2)/3)));
 const protectedWithGraceSeconds=required+3*conversationalGraceSeconds;
 const extensionDecisionSeconds=25; // existing 10s spoken offer and 15s reserved decision window
 const earliestOffer=Math.max(0,p.pitchSeconds-(p.pitchWarningSeconds??10)-1.5);
 const pitchExtensionRequired=protectedChallengeReserve(p)+earliestOffer+extensionDecisionSeconds+p.pitchExtensionSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds+decision+platform.finalizationReserveSeconds+2*conversationalGraceSeconds;
 const challengeEnabled=!!p.endingPolicy?.enabled&&!!p.endingPolicy.challengesEnabled&&(p.endingPolicy.maxChallenges??1)>0;
 const challengeLatestAt=challengeEnabled&&p.endingPolicy?.challengeSeconds!==undefined?platform.reserveSeconds-(p.endingPolicy.challengeSeconds+p.assessmentHardTimeoutSeconds+decision+platform.finalizationReserveSeconds+p.verdictSeconds+1):null;
 return {target,conversationalGraceSeconds,protectedWithGraceSeconds,protectedStageSeconds:hard,decisionSeconds:decision,finalizationReserveSeconds:platform.finalizationReserveSeconds,requiredActiveSeconds:required,activeMaximum:platform.reserveSeconds,setupSeconds:SETUP_SECONDS,outerReserveSeconds:OUTER_RESERVE_SECONDS,extensionDecisionSeconds,pitchExtensionRequired,pitchExtensionPossible:p.pitchMaxExtensions>0&&pitchExtensionRequired<=platform.reserveSeconds,challengeLatestAt,challengePossibleAtTarget:challengeLatestAt!==null&&target<=challengeLatestAt,optionalPitchSeconds:p.pitchExtensionSeconds*p.pitchMaxExtensions,optionalChallengeSeconds:p.endingPolicy?.enabled&&p.endingPolicy.challengesEnabled?p.endingPolicy.maxAdditionalSeconds:0,compatible:required<=platform.reserveSeconds};
}
export function assertDurationCompatible(p:Policy,platform:ReservationPolicy){
 const d=effectiveDuration(p,platform);if(!d.compatible)throw Error("Boss duration exceeds protected platform allowance");return d;
}

// Only new admissions pin the allowance. Historical snapshots keep their old deadlines.
export function pinnedSpeechGrace(snapshot:unknown){const v=(snapshot as {effectiveDuration?:{conversationalGraceSeconds?:unknown}})?.effectiveDuration?.conversationalGraceSeconds;return typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=6?v:0;}
export function protectedSpeechDeadline(now:number,seconds:number,grace:number,activeEnd:number,remainingMandatorySeconds:number){return Math.min(now+(seconds+grace)*1000,activeEnd-remainingMandatorySeconds*1000);}

// Explicit configured restricted acceptance allowance: keep normal stage targets, reserve one full objection and reassessment.
export function protectedChallengeReserve(p:Policy){const e=p.endingPolicy;return e?.enabled&&e.protectOneChallenge&&e.challengesEnabled&&(e.maxChallenges??0)>0&&e.challengeSeconds?e.challengeSeconds+p.assessmentHardTimeoutSeconds+p.verdictSeconds+e.decisionSeconds+3:0;}
export function acceptanceReservation(p:Policy,base:ReservationPolicy):ReservationPolicy{const extra=protectedChallengeReserve(p);if(!extra)return base;if((p.endingPolicy?.maxAdditionalSeconds??0)<(p.endingPolicy?.challengeSeconds??0)+p.assessmentHardTimeoutSeconds)throw Error("Configured challenge allowance cannot cover full reassessment");const normal=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds+(p.endingPolicy?.decisionSeconds??0)+base.finalizationReserveSeconds+18+2;return {...base,reserveSeconds:Math.max(base.reserveSeconds,normal+extra)};}
export function pinnedChallengeReserve(snapshot:unknown){const p=(snapshot as {meetingPolicy?:Policy})?.meetingPolicy;return p?protectedChallengeReserve(p):0;}
