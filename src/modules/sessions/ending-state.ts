import {z} from "zod";
import type {EndingPolicy} from "@/config/ending-policy";
import type {HistoryTurn} from "@/integrations/napster/contracts";
export const challengeRequestSchema=z.object({reason:z.string().trim().min(3).max(1000),rubricItemIds:z.array(z.uuid()).min(1).max(100).refine(v=>new Set(v).size===v.length),source:z.enum(["owner","provider_observed","agent_interpreted"]),utterance:z.string().max(500).optional()}).strict();
export type ChallengeRequest=z.infer<typeof challengeRequestSchema>;
const challengeSchema=challengeRequestSchema.extend({id:z.string().min(1).max(128),startedAt:z.iso.datetime(),baseRevision:z.number().int().nonnegative()});
export type Challenge= z.infer<typeof challengeSchema>;
export const endingStateSchema=z.object({version:z.literal(1),id:z.string().min(1).max(128),phase:z.enum(["conclusion","decision","challenge","reassessment"]),count:z.number().int().min(0).max(3),usedMs:z.number().int().nonnegative(),openedAt:z.iso.datetime(),deadline:z.iso.datetime(),observation:z.enum(["adjacent_speech","bounded_fallback"]).optional(),challenge:challengeSchema.optional()}).strict();
export type EndingState=z.infer<typeof endingStateSchema>;
export function readEndingState(context:unknown){return endingStateSchema.safeParse((context as {ending?:unknown})?.ending).data??null;}
export function conclusionState(id:string,now:number,deadline:number,previous?:EndingState):EndingState{return {version:1,id,phase:"conclusion",count:previous?.count??0,usedMs:previous?.usedMs??0,openedAt:new Date(now).toISOString(),deadline:new Date(deadline).toISOString()};}
// Verdict target is not proof of playback completion. Bound fallback by the reserved active window.
export function conclusionDeadline(now:number,activeEnd:number,reserveSeconds:number,decisionSeconds:number){return Math.max(now,activeEnd-(reserveSeconds+decisionSeconds)*1000);}
export function verdictPlaybackComplete(v:{openedAt:number;startedAt:number;endedAt:number;now:number;quietAt:number;talking:boolean;busy:boolean;completed:boolean}){return Number.isFinite(v.openedAt)&&v.startedAt>=v.openedAt&&v.endedAt>=v.startedAt&&v.quietAt>0&&v.now-Math.max(v.endedAt,v.quietAt)>=2500&&!v.talking&&!v.busy&&v.completed;}
export function challengeAvailable(p:EndingPolicy,s:EndingState,now:number,activeDeadline:number,reserve:number,verdictSeconds:number,reassessmentSeconds:number){
 return p.challengesEnabled&&s.phase==="decision"&&s.count<p.maxChallenges&&now<Date.parse(s.deadline)&&p.maxAdditionalSeconds*1000-s.usedMs>=(p.challengeSeconds+reassessmentSeconds)*1000&&activeDeadline-now>=(p.challengeSeconds+reassessmentSeconds+p.decisionSeconds+reserve+verdictSeconds)*1000+1000;
}
export function spentChallenge(s:EndingState,now:number){return s.usedMs+(s.challenge?Math.max(0,now-Date.parse(s.challenge.startedAt)):0);}
export function nextDecision(s:EndingState,id:string,now:number,cap:number,p:EndingPolicy,observation?:"adjacent_speech"|"bounded_fallback"):EndingState|null{
 const until=Math.min(now+p.decisionSeconds*1000,cap);if(until<=now)return null;
 return {...s,id,phase:"decision",openedAt:new Date(now).toISOString(),deadline:new Date(until).toISOString(),usedMs:spentChallenge(s,now),challenge:undefined,observation};
}
const normalize=(s:string)=>s.toLowerCase().replace(/[’]/g,"'").replace(/[^\p{L}\p{N}]+/gu," ").trim();
// Contextual decision classifier for the already-open ending window, not payment authorization.
export function clearEndingDecision(text:string,decision:"finish"|"challenge"){
 const t=text.trim().toLowerCase().replace(/[’]/g,"'");
 if(!t||t.length>500||/^(why|how|what|which|could you|can you|would you|could i|can i)\b/.test(t)||/\?|\b(maybe|perhaps|not sure|unsure|might|if|what if|wait|not yet)\b/.test(t))return false;
 const objection=/\b(i (?:disagree|dispute|challenge|don't agree|do not agree|want to (?:challenge|dispute|reassess))|you (?:overlooked|misunderstood|missed)|(?:your|that|this|the) (?:score|assessment|criterion|verdict|conclusion|reasoning|assumption|evaluation|rating|interpretation) (?:is|was|seems) (?:incorrect|wrong|unfair|not fair)|(?:please )?(?:reassess|reconsider) (?:the|this|that|your|my)|that's (?:wrong|incorrect|not fair)|that is (?:wrong|incorrect|not fair))\b/.test(t);
 if(decision==="challenge")return objection&&!/\b(no need to|don't want to|do not want to|not going to|i don't disagree|i do not disagree|i agree with the verdict)\b/.test(t);
 // Agreement with a single criterion or a polite thanks embedded in another
 // request is not a meeting-ending decision. Accept stand-alone acknowledgments
 // or a clear explicit closing; ambiguity falls back to the existing timer/UI.
 if(objection||/\b(but|however|except|one more|another question|before we|don't|do not|why|how|what|which|explain|clarify|tell me|can you|could you|would you|can i|could i)\b/.test(t))return false;
 const clean=t.replace(/[,!.]+/g," ").replace(/\s+/g," ").trim();
 const standalone=/^(?:(?:okay|ok|alright|yes|well) )?(?:that's (?:all|fair|enough)|that is (?:all|fair|enough)|i agree|i accept|i'm done|we're done|we are done|nothing else|no (?:more|further) questions|thanks|thank you|goodbye|bye)(?: (?:boss|thanks|thank you|goodbye|bye))*$/;
 const explicit=/\b(let's (?:finish|end|wrap up)|(?:finish|end|close) (?:the |this )?(?:meeting|review|session)|no (?:more|further) questions|nothing else)\b/;
 return standalone.test(clean)||explicit.test(clean);
}
export function endingVoiceEvidence(utterance:string,decision:"finish"|"challenge",openedAt:number,turns:HistoryTurn[]|undefined,now=Date.now()){
 if(!clearEndingDecision(utterance,decision))return null;
 const latest=(turns??[]).filter(t=>t.role==="user"&&!t.interrupted&&t.timestamp*1000>=openedAt&&t.timestamp*1000>=now-30000&&t.timestamp*1000<=now+2000).at(-1);
 if(latest&&normalize(latest.text)!==normalize(utterance))return null;
 return {source:latest?"provider_observed" as const:"agent_interpreted" as const,utterance:latest?.text??utterance};
}
