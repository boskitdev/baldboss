import type {ReservationPolicy} from "./admission";
import {SETUP_SECONDS,OUTER_RESERVE_SECONDS} from "./meeting-clock";
export type Policy={pitchSeconds:number;improvementSeconds:number;verdictSeconds:number;assessmentTargetSeconds:number;assessmentHardTimeoutSeconds:number;pitchExtensionSeconds:number;pitchMaxExtensions:number;pitchWarningSeconds?:number;optionalTimeStrategy?:"flexible"|"protected_extension_challenge";pitchCaptureSeconds?:number;extensionOfferSeconds?:number;extensionDecisionSeconds?:number;endingPolicy?:{decisionSeconds:number;enabled:boolean;protectOneChallenge?:boolean;challengesEnabled?:boolean;maxAdditionalSeconds:number;challengeSeconds?:number;maxChallenges?:number}};
// New admissions opt into the shared reservation model; historical snapshots retain their clocks.
export function pitchCaptureAllowance(p:Policy){return p.optionalTimeStrategy?p.pitchCaptureSeconds??20:0;}
export function extensionTiming(p:Policy){return p.optionalTimeStrategy?{offerSeconds:p.extensionOfferSeconds??12,decisionSeconds:p.extensionDecisionSeconds??15,schedulerSlackSeconds:3}:{offerSeconds:10,decisionSeconds:15,schedulerSlackSeconds:0};}
export function pitchTailSeconds(p:Policy,finalization:number,grace:number,challenge:number){return pitchCaptureAllowance(p)+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds+(p.endingPolicy?.enabled?p.endingPolicy.decisionSeconds:0)+finalization+2*grace+challenge;}
export function protectedExtensionRequirement(p:Policy,finalization:number,grace:number,challenge:number){const e=extensionTiming(p);return p.pitchSeconds+grace+e.offerSeconds+e.decisionSeconds+e.schedulerSlackSeconds+p.pitchExtensionSeconds+pitchTailSeconds(p,finalization,grace,challenge)+2;}
export function effectiveDuration(p:Policy,platform:ReservationPolicy){
 const target=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentTargetSeconds;
 const hard=p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds+pitchCaptureAllowance(p);
 const decision=p.endingPolicy?.enabled?p.endingPolicy.decisionSeconds:0;
 const required=hard+decision+platform.finalizationReserveSeconds;
 // Divide only spare protected seconds, leaving two seconds for scheduler jitter.
 const conversationalGraceSeconds=Math.max(0,Math.min(6,Math.floor((platform.reserveSeconds-required-2)/3)));
 const protectedWithGraceSeconds=required+3*conversationalGraceSeconds;
 const timing=extensionTiming(p),extensionDecisionSeconds=timing.offerSeconds+timing.decisionSeconds+timing.schedulerSlackSeconds;
 const earliestOffer=Math.max(0,p.pitchSeconds-(p.pitchWarningSeconds??10)-1.5);
 const pitchExtensionRequired=p.optionalTimeStrategy?protectedExtensionRequirement(p,platform.finalizationReserveSeconds,conversationalGraceSeconds,p.optionalTimeStrategy==="protected_extension_challenge"?protectedChallengeReserve(p):0):protectedChallengeReserve(p)+earliestOffer+extensionDecisionSeconds+p.pitchExtensionSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds+decision+platform.finalizationReserveSeconds+2*conversationalGraceSeconds;
 const challengeEnabled=!!p.endingPolicy?.enabled&&!!p.endingPolicy.challengesEnabled&&(p.endingPolicy.maxChallenges??1)>0;
 const challengeLatestAt=challengeEnabled&&p.endingPolicy?.challengeSeconds!==undefined?platform.reserveSeconds-(p.endingPolicy.challengeSeconds+p.assessmentHardTimeoutSeconds+decision+platform.finalizationReserveSeconds+p.verdictSeconds+1):null;
 return {target,optionalTimeStrategy:p.optionalTimeStrategy??"legacy",pitchCaptureSeconds:pitchCaptureAllowance(p),extensionOfferSeconds:timing.offerSeconds,usableExtensionDecisionSeconds:timing.decisionSeconds,conversationalGraceSeconds,protectedWithGraceSeconds,protectedStageSeconds:hard,decisionSeconds:decision,finalizationReserveSeconds:platform.finalizationReserveSeconds,requiredActiveSeconds:required,activeMaximum:platform.reserveSeconds,setupSeconds:SETUP_SECONDS,outerReserveSeconds:OUTER_RESERVE_SECONDS,extensionDecisionSeconds,pitchExtensionRequired,pitchExtensionPossible:p.pitchMaxExtensions>0&&pitchExtensionRequired<=platform.reserveSeconds,challengeLatestAt,challengePossibleAtTarget:challengeLatestAt!==null&&target<=challengeLatestAt,optionalPitchSeconds:p.pitchExtensionSeconds*p.pitchMaxExtensions,optionalChallengeSeconds:p.endingPolicy?.enabled&&p.endingPolicy.challengesEnabled?p.endingPolicy.maxAdditionalSeconds:0,compatible:required<=platform.reserveSeconds};
}
export function assertDurationCompatible(p:Policy,platform:ReservationPolicy){
 const d=effectiveDuration(p,platform);if(!d.compatible)throw Error("Boss duration exceeds protected platform allowance");return d;
}

// Only new admissions pin the allowance. Historical snapshots keep their old deadlines.
export function pinnedSpeechGrace(snapshot:unknown){const v=(snapshot as {effectiveDuration?:{conversationalGraceSeconds?:unknown}})?.effectiveDuration?.conversationalGraceSeconds;return typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=6?v:0;}
export function protectedSpeechDeadline(now:number,seconds:number,grace:number,activeEnd:number,remainingMandatorySeconds:number){return Math.min(now+(seconds+grace)*1000,activeEnd-remainingMandatorySeconds*1000);}

// Explicit configured restricted acceptance allowance: keep normal stage targets, reserve one full objection and reassessment.
export function protectedChallengeReserve(p:Policy){const e=p.endingPolicy;return e?.enabled&&e.protectOneChallenge&&e.challengesEnabled&&(e.maxChallenges??0)>0&&e.challengeSeconds?e.challengeSeconds+p.assessmentHardTimeoutSeconds+p.verdictSeconds+e.decisionSeconds+3:0;}
export function acceptanceReservation(p:Policy,base:ReservationPolicy):ReservationPolicy{const extra=protectedChallengeReserve(p);if(!extra&&!p.optionalTimeStrategy)return base;if(extra&&(p.endingPolicy?.maxAdditionalSeconds??0)<(p.endingPolicy?.challengeSeconds??0)+p.assessmentHardTimeoutSeconds)throw Error("Configured challenge allowance cannot cover full reassessment");const normal=pitchCaptureAllowance(p)+p.pitchSeconds+p.improvementSeconds+p.verdictSeconds+2*p.assessmentHardTimeoutSeconds+(p.endingPolicy?.decisionSeconds??0)+base.finalizationReserveSeconds+18+2;const extension=p.optionalTimeStrategy==="protected_extension_challenge"&&p.pitchMaxExtensions>0?protectedExtensionRequirement(p,base.finalizationReserveSeconds,6,extra):0;return {...base,reserveSeconds:Math.max(base.reserveSeconds,normal+extra,extension)};}
export function pinnedChallengeReserve(snapshot:unknown){const p=(snapshot as {meetingPolicy?:Policy})?.meetingPolicy;return p&&p.optionalTimeStrategy!=="flexible"?protectedChallengeReserve(p):0;}

// The granted extension remains within its existing reservation; target is not the cutoff.
export function extendedPitchBoundary(v:{now:number;decisionCap:number;seconds:number;grace:number;activeDeadline:number;tailSeconds:number}){const target=Math.min(v.decisionCap,v.now+v.seconds*1000),hard=Math.min(target+v.grace*1000,v.decisionCap+v.grace*1000,v.activeDeadline-v.tailSeconds*1000);return target>v.now&&hard>=target?{target,hard}:null;}
