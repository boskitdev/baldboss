// New authorized live-hardening and production mirror admissions may pin this policy. Existing reservations remain unchanged.
export function trialMeetingPolicy<T extends {pitchSeconds:number;improvementSeconds:number;verdictSeconds:number;assessmentTargetSeconds:number;assessmentHardTimeoutSeconds:number;pitchMaxExtensions:number;pitchExtensionSeconds:number;extensionOfferSeconds?:number;extensionDecisionSeconds?:number;endingPolicy:{protectOneChallenge?:boolean;maxChallenges:number}}>(p:T):T{
 return {...p,pitchSeconds:75,improvementSeconds:90,verdictSeconds:25,assessmentTargetSeconds:20,assessmentHardTimeoutSeconds:45,pitchMaxExtensions:1,pitchExtensionSeconds:30,extensionOfferSeconds:25,extensionDecisionSeconds:15,endingPolicy:{...p.endingPolicy,protectOneChallenge:false,maxChallenges:Math.min(1,p.endingPolicy.maxChallenges)}};
}
export function trialHoldDeadline(v:{now:number;deadline:number;activeEnd:number;tailSeconds:number;count:number}):number|null{
 if(![v.now,v.deadline,v.activeEnd,v.tailSeconds,v.count].every(Number.isFinite)||v.count<0||v.count>=2||v.tailSeconds<0||v.deadline-v.now<1000||v.deadline-v.now>10000)return null;
 const next=Math.min(v.deadline+15000,v.activeEnd-v.tailSeconds*1000);
 return next-v.deadline>=3000?next:null;
}
