import {expect,it} from "vitest";
import {defaultStagePlan,resolveStagePlan,stageOptionalActionAllowed,stageKey} from "@/config/stage-plan";
import {assertDurationCompatible,effectiveDuration} from "@/modules/sessions/duration-policy";
import {activeReservation} from "@/modules/sessions/controlled-policy";
import {compactMeetingPolicy} from "@/modules/sessions/compact-policy";
it("normalizes only the legacy research mismatch and rejects new inconsistent configurations",()=>{
 const p=defaultStagePlan();p.stages.initial_assessment.optionalActions=["record_evidence"];
 expect(()=>resolveStagePlan(p,[])).toThrow("Action unavailable");
 expect(resolveStagePlan(p,[],true).stages.initial_assessment.optionalActions).toEqual([]);
 expect(stageOptionalActionAllowed({stagePlan:p},"pitch","initial_assessment","record_evidence")).toBe(false);
 expect(stageOptionalActionAllowed({stagePlan:p},"pitch","initial_assessment","record_evidence",true)).toBe(true);
 expect(stageOptionalActionAllowed({stagePlan:p},"pitch","initial_assessment","update_context",true)).toBe(false);
 expect(stageOptionalActionAllowed({stagePlan:p},"pitch","initial_assessment","submit_assessment",true)).toBe(false);
 expect(stageKey("pitch","initial_assessment",true)).toBe("pitch");
 expect(stageOptionalActionAllowed({stagePlan:{version:999}},"pitch","idle","record_evidence")).toBe(false);
 expect(stageOptionalActionAllowed({},"pitch","idle","record_evidence")).toBe(true);
});
it("resolves compact duration before admitting and rejects longer unprotected configurations",()=>{
 const p=activeReservation("evaluation");
 expect(effectiveDuration(compactMeetingPolicy,p)).toMatchObject({target:150,protectedStageSeconds:180,requiredActiveSeconds:195,activeMaximum:225,compatible:true});
 expect(()=>assertDurationCompatible({...compactMeetingPolicy,pitchSeconds:180},p)).toThrow("protected platform");
});

import {runtimeStageActions,runtimeStageInstruction} from "@/modules/sessions/runtime-actions";
import {defaultEndingPolicy} from "@/config/ending-policy";
it("holds Pitch tools during extension decisions and aligns challenge research with actual policy",()=>{
 const plan=defaultStagePlan(),snapshot={stagePlan:plan,boss:{research:{enabled:true}},meetingPolicy:{...compactMeetingPolicy,allowVoiceDraftChanges:true,endingPolicy:defaultEndingPolicy}};
 const hold={extensionDecision:{state:"awaiting"}};
 expect(runtimeStageActions(snapshot,"pitch","idle",hold)).toEqual(["get_session_state","get_evaluation_rubric"]);
 expect(runtimeStageActions(snapshot,"pitch","idle",{extensionDecision:{state:"reserved"}})).toEqual(["get_session_state","get_evaluation_rubric","record_evidence"]);
 expect(runtimeStageActions(snapshot,"pitch","initial_assessment",{pitchCapturePending:true})).toContain("record_evidence");
 expect(runtimeStageActions(snapshot,"pitch","initial_assessment",{})).not.toContain("record_evidence");
 const ending={version:1,id:"e",phase:"challenge",count:1,usedMs:0,openedAt:new Date().toISOString(),deadline:new Date(Date.now()+30000).toISOString(),challenge:{id:"c",startedAt:new Date().toISOString(),baseRevision:0,reason:"Dispute criterion",rubricItemIds:["11111111-1111-4111-8111-111111111111"],source:"owner"}};
 expect(runtimeStageActions(snapshot,"verdict","idle",{ending})).toContain("record_evidence");
 expect(runtimeStageActions(snapshot,"verdict","idle",{ending:{...ending,challenge:undefined}})).not.toContain("record_evidence");
 expect(runtimeStageInstruction(snapshot,"verdict","idle",{ending})).toContain('"record_evidence"');
 expect(runtimeStageActions({...snapshot,boss:{research:{enabled:false}}},"verdict","idle",{ending})).not.toContain("record_evidence");
 expect(runtimeStageActions(snapshot,"verdict","final_assessment",{ending:{...ending,phase:"reassessment"}})).not.toContain("record_evidence");
 expect(runtimeStageActions(snapshot,"verdict","idle",{ending:{...ending,phase:"decision"}})).not.toContain("record_evidence");
 expect(runtimeStageActions({...snapshot,stagePlan:{version:999}},"verdict","idle",{ending})).toEqual([]);
});
it("discloses the compact profile's actual optional time limitations",()=>{
 const d=effectiveDuration({...compactMeetingPolicy,endingPolicy:defaultEndingPolicy},activeReservation("evaluation"));
 expect(d).toMatchObject({target:150,requiredActiveSeconds:205,activeMaximum:225,extensionDecisionSeconds:25,pitchExtensionPossible:false,challengeLatestAt:124,challengePossibleAtTarget:false});
});

it("reserves a full configured challenge without extending the normal meeting target",()=>{const policy={...compactMeetingPolicy,endingPolicy:{...defaultEndingPolicy,protectOneChallenge:true}},reserved=activeReservation("evaluation",undefined,policy),d=effectiveDuration(policy,reserved);expect(reserved.reserveSeconds).toBe(313);expect(d).toMatchObject({target:150,requiredActiveSeconds:205,conversationalGraceSeconds:6,activeMaximum:313,challengeLatestAt:212,challengePossibleAtTarget:true,pitchExtensionPossible:false});expect(()=>activeReservation("evaluation",undefined,{...policy,endingPolicy:{...policy.endingPolicy,maxAdditionalSeconds:30}})).toThrow();});
