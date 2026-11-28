import {describe,it,expect} from "vitest";
import {composeMeetingProfile} from "@/modules/sessions/meeting-instructions";
import {resolveMeetingPolicy} from "@/config/policies";
import type {RuntimeRubric} from "@/modules/evaluation/engine";
const base={pitchSeconds:45,improvementSeconds:60,verdictSeconds:15,assessmentTargetSeconds:15,assessmentHardTimeoutSeconds:30,pitchExtensionSeconds:60,pitchMaxExtensions:3,pitchWarningSeconds:10,reconnectGraceSeconds:15};
describe("configured conversation",()=>{
 it("passes pinned persona, assigned rubric, research and policy without hardcoded opening",()=>{const rubric={name:"Custom review",items:[{name:"Custom criterion",evaluationInstructions:"Ask about constraints",researchInstructions:"Research only if needed"}]} as RuntimeRubric;const policy=resolveMeetingPolicy(base,{pitchSeconds:90,allowVoiceDraftChanges:true});const profile=composeMeetingProfile(rubric,policy,"brief",{integration:false,research:false,language:"vi",persona:"Speak gently. Ask one question."});expect(profile).toMatchObject({bossPersona:"Speak gently. Ask one question.",meetingLanguage:"vi",rubric,meetingPolicy:{pitchSeconds:90,allowVoiceDraftChanges:true}});expect(profile.runtimeRules.join(" ")).toContain("Native web search is disabled");});
 it("can disable voice delegation in the pinned override",()=>expect(resolveMeetingPolicy({...base,allowVoiceDraftChanges:true},{allowVoiceDraftChanges:false}).allowVoiceDraftChanges).toBe(false));
});
