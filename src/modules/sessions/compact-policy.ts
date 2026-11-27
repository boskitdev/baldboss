export const compactMeetingPolicy={pitchSeconds:45,improvementSeconds:60,verdictSeconds:15,assessmentTargetSeconds:15,assessmentHardTimeoutSeconds:30,pitchExtensionSeconds:60,pitchMaxExtensions:3,pitchWarningSeconds:10} as const;
export const quickReviewSlug="product-idea-quick-review";
export type ExtensionDecision={id:string;generation:string;originalDeadline:string;decisionDeadline:string;nextDeadline:string;extensionSeconds:number};
export function planExtensionDecision(input:{now:number;stageDeadline:number;activeDeadline:number;extensions:number;maxExtensions:number;extensionSeconds:number;warningSeconds:number;reserveSeconds:number}){
 const {now,stageDeadline,activeDeadline,extensions,maxExtensions,extensionSeconds,warningSeconds,reserveSeconds}=input;
 if(!Number.isFinite(stageDeadline)||!Number.isFinite(activeDeadline)||now>=stageDeadline||stageDeadline-now>warningSeconds*1000+1500||extensions>=maxExtensions)return null;
 const nextDeadline=stageDeadline+extensionSeconds*1000,decisionDeadline=Math.min(stageDeadline+8000,activeDeadline-reserveSeconds*1000);
 if(nextDeadline+reserveSeconds*1000>activeDeadline||decisionDeadline<=now+2000||decisionDeadline>=nextDeadline)return null;
 return {nextDeadline,decisionDeadline};
}
export function shouldConfirmOpening(state:string){return state==="completed"||state==="superseded";}
export function verdictInstruction(v:{score:string|null;coverageBps:number;verdict:string|null;acceptedChanges:number}){
 const result=v.score===null||v.verdict===null?"Official overall score and verdict unavailable: review incomplete, coverage "+v.coverageBps/100+"%. Never name an overall verdict or guess a score.":"Official final score: "+v.score+"/100. Official verdict: "+v.verdict+".";
 return "VERDICT ONLY. Previous rounds and pending questions are superseded. "+result+" Accepted changes: "+v.acceptedChanges+". "+(v.acceptedChanges===0?"The revised proposal is unchanged. ":"")+"Say the result, one weakness and one concrete next action in at most two short sentences. No questions or new scoring.";
}

export function needsPitchCapture(hasValidCandidate:boolean,hasExtensionDecision:boolean,supervisedEvaluation:boolean){return !hasValidCandidate||hasExtensionDecision||supervisedEvaluation;}
