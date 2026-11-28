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
