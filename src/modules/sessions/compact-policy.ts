export const compactMeetingPolicy={pitchSeconds:45,improvementSeconds:60,verdictSeconds:15,assessmentTargetSeconds:15,assessmentHardTimeoutSeconds:30,pitchExtensionSeconds:60,pitchMaxExtensions:3,pitchWarningSeconds:10} as const;
export const quickReviewSlug="product-idea-quick-review";
export type WarningObservation="matched_caption"|"adjacent_speech"|"bounded_fallback";
export type ExtensionDecision={id:string;generation:string;originalDeadline:string;decisionDeadline:string;nextDeadline:string;extensionSeconds:number;state?:"reserved"|"awaiting";warningDeadline?:string;warningObservation?:WarningObservation;warningObservedAt?:string;decisionSeconds?:number;missingContext?:string[]};
export function planExtensionDecision(input:{now:number;stageDeadline:number;activeDeadline:number;extensions:number;maxExtensions:number;extensionSeconds:number;warningSeconds:number;reserveSeconds:number;stageTarget?:number;offerSeconds?:number;decisionSeconds?:number;schedulerSlackSeconds?:number}){
 const {now,stageDeadline,activeDeadline,extensions,maxExtensions,extensionSeconds,warningSeconds,reserveSeconds}=input;
 if(!Number.isFinite(stageDeadline)||!Number.isFinite(activeDeadline)||now>=stageDeadline||(input.stageTarget??stageDeadline)-now>warningSeconds*1000+1500||extensions>=maxExtensions)return null;
 const warningDeadline=now+(input.offerSeconds??10)*1000,decisionDeadline=warningDeadline+((input.decisionSeconds??15)+(input.schedulerSlackSeconds??0))*1000,nextDeadline=decisionDeadline+extensionSeconds*1000;
 if(nextDeadline+reserveSeconds*1000>activeDeadline)return null;
 return {nextDeadline,decisionDeadline,warningDeadline};
}
export function shouldConfirmOpening(state:string){return state==="completed"||state==="superseded";}
export function verdictInstruction(v:{score:string|null;coverageBps:number;verdict:string|null;acceptedChanges:number}){
 const result=v.score===null||v.verdict===null?"Official overall score and verdict unavailable: review incomplete, coverage "+v.coverageBps/100+"%. Never name an overall verdict or guess a score.":"Official final score: "+v.score+"/100. Official verdict: "+v.verdict+".";
 return "VERDICT ONLY. Previous rounds and pending questions are superseded. "+result+" Accepted changes: "+v.acceptedChanges+". "+(v.acceptedChanges===0?"The revised proposal is unchanged. ":"")+"Explain what this means, what improved, the consequential weakness and useful next action naturally using the configured persona and rubric. Do not read out numbers, criterion keys or enum names. Do not claim completed validation from a plan. No new scoring.";
}

export function needsPitchCapture(hasValidCandidate:boolean,hasExtensionDecision:boolean,supervisedEvaluation:boolean){return !hasValidCandidate||hasExtensionDecision||supervisedEvaluation;}

export const extensionWarning="We're running out of pitch time. Would you like another minute?";
export function decisionWindow(now:number,d:ExtensionDecision,observation:WarningObservation){
 if(d.state!=="reserved"||!d.warningDeadline)return null;const warning=Date.parse(d.warningDeadline),reserved=Date.parse(d.decisionDeadline);if(observation==="bounded_fallback"&&now<warning)return null;const until=d.decisionSeconds===undefined?Math.min(now+13000,reserved):now+d.decisionSeconds*1000;if(until>reserved||until-now<(d.decisionSeconds??10)*1000)return null;return {...d,state:"awaiting" as const,warningObservation:observation,warningObservedAt:new Date(now).toISOString(),decisionDeadline:new Date(until).toISOString()};
}
export function matchesExtensionWarning(text:string){const s=text.toLowerCase().replace(/[^a-z\s]/g,"").replace(/\s+/g," ").trim();return /running out of pitch time/.test(s)&&/would you like another minute/.test(s);}

// SDK sendCommand does not expose a response identity. This is observed adjacent speech,
// never a claim of command correlation. No-ID endings cannot satisfy it.
export function adjacentWarningSpeech(rows:import("./captions").Caption[],sentAt:number){const turns=rows.filter(c=>(c.observedAt??0)>=sentAt&&c.speaker==="boss"&&c.speechStarted);const first=turns[0];return !!first&&!!first.providerTalkId&&first.speechEndTalkId===first.providerTalkId&&first.speechEnded===true&&!first.interrupted&&!rows.some(c=>c.speaker==="user"&&(c.observedAt??0)>=sentAt&&(c.observedAt??0)<=(first.speechEndedAt??0));}
