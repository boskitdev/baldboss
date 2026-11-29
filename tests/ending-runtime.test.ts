import {conversationalBoundary} from "@/modules/sessions/voice-orchestration";
import {expect,it} from "vitest";
import {defaultEndingPolicy,endingPolicySchema} from "@/config/ending-policy";
import {clearEndingDecision,endingVoiceEvidence,conclusionState,nextDecision,challengeAvailable} from "@/modules/sessions/ending-state";
it("uses a bounded decision window without inventing time",()=>{const now=Date.now(),p=defaultEndingPolicy,s=conclusionState("a",now,now+15000),d=nextDecision(s,"b",now,now+100000,p)!;expect(Date.parse(d.deadline)-now).toBe(10000);expect(challengeAvailable(p,d,now,now+101000,15,15,30)).toBe(true);expect(challengeAvailable(p,d,now,now+40000,15,15,30)).toBe(false);expect(challengeAvailable(p,{...d,count:3},now,now+100000,15,15,30)).toBe(false);expect(endingPolicySchema.safeParse({...p,maxAdditionalSeconds:10}).success).toBe(false);});
it("distinguishes final spoken decision from a clarification or objection",()=>{expect(clearEndingDecision("That's all, thanks","finish")).toBe(true);expect(clearEndingDecision("I disagree with that criterion","challenge")).toBe(true);expect(clearEndingDecision("How can you say that's fair","finish")).toBe(false);expect(clearEndingDecision("Maybe I disagree","challenge")).toBe(false);expect(endingVoiceEvidence("I agree","finish",Date.now()-1000,undefined)?.source).toBe("agent_interpreted");});

it("lets a current spoken turn finish within the protected bound",()=>{expect(conversationalBoundary({userTalking:true,bossTalking:false},500,10000)).toBe("wait");expect(conversationalBoundary({userTalking:false,bossTalking:true},500,10000)).toBe("wait");expect(conversationalBoundary(null,1300,10000)).toBe("bounded_fallback");expect(conversationalBoundary({userTalking:false,bossTalking:false},500,10000)).toBe("ready");expect(conversationalBoundary({userTalking:true,bossTalking:false},500,1500)).toBe("expired");});

import {currentAssessment} from "@/modules/evaluation/current-assessment";
it("never interprets partial agreement, a follow-up question or unrelated wrong/missed words as a final decision",()=>{
 for(const t of ["I agree with the first criterion","Thanks, explain the customer score","That's fair but I have another question","I agree with your market point, thanks","I agree can you explain the score"])expect(clearEndingDecision(t,"finish"),t).toBe(false);
 for(const t of ["The competitor got it wrong","I missed lunch","I don't disagree","I don't want to challenge the score"])expect(clearEndingDecision(t,"challenge"),t).toBe(false);
 expect(clearEndingDecision("Okay, that's all, thank you","finish")).toBe(true);
 expect(clearEndingDecision("Your score is wrong","challenge")).toBe(true);
 expect(clearEndingDecision("I want to challenge the demand assumption","challenge")).toBe(true);
});
it("selects the same latest finalized assessment for history, live scorecard and report regardless of row order",()=>{
 const at=new Date(),rows=[{id:"original",phase:"final",revisionNo:0,finalizedAt:at},{id:"unfinished",phase:"final",revisionNo:3,finalizedAt:null},{id:"initial",phase:"initial",revisionNo:0,finalizedAt:at},{id:"corrected",phase:"final",revisionNo:2,finalizedAt:at},{id:"first correction",phase:"final",revisionNo:1,finalizedAt:at}];
 expect(currentAssessment(rows,"final")?.id).toBe("corrected");
 expect(currentAssessment([...rows].reverse(),"final")?.id).toBe("corrected");
 expect(currentAssessment(rows,"initial")?.id).toBe("initial");
 expect(currentAssessment(rows.filter(r=>!r.finalizedAt),"final")).toBeUndefined();
});

it("requires separate reassessment hard time for the actual unavailable 58.9s decision and accepts a protected 101s",()=>{const now=100000,p={...defaultEndingPolicy,protectOneChallenge:true},d=nextDecision(conclusionState("a",now,now+15000),"b",now,now+100000,p)!;expect(challengeAvailable(p,d,now,now+58900,15,15,30)).toBe(false);expect(challengeAvailable(p,d,now,now+100999,15,15,30)).toBe(false);expect(challengeAvailable(p,d,now,now+101000,15,15,30)).toBe(true);expect(challengeAvailable({...p,maxAdditionalSeconds:59},d,now,now+150000,15,15,30)).toBe(false);});
