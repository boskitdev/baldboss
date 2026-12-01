import {pinnedStagePlan,stageKey,stageInstruction,stageOptionalActionAllowed,platformActions,optionalActions} from "@/config/stage-plan";
import {endingPolicy} from "@/config/ending-policy";
import {readEndingState} from "./ending-state";

// The pinned stage plan defines capabilities; the actual server phase and policy
// narrow them. A decision hold is not another conversational Pitch interval.
export function runtimeStageActions(snapshot:unknown,stage:string,processing:string,context:unknown){
 const ctx=context as {pitchCapturePending?:boolean;extensionDecision?:{state?:string}|null}|null;
 const capture=ctx?.pitchCapturePending===true&&stage==="pitch"&&processing==="initial_assessment";
 const p=(snapshot as {meetingPolicy?:{allowVoiceDraftChanges?:boolean;pitchMaxExtensions?:number};boss?:{research?:{enabled?:boolean}}});
 const e=readEndingState(context),ep=endingPolicy(snapshot);
 let plan;try{plan=pinnedStagePlan(snapshot);}catch{return [];}
 const attempt=(context as {researchAttempts?:Record<string,{deadline:number}>}|null)?.researchAttempts?.[stage];const research=p?.boss?.research?.enabled===true&&plan.stages[stageKey(stage,processing,capture)].researchCheckpoint?.requirement!=="disabled"&&(!attempt||Date.now()<attempt.deadline);
 const key=stageKey(stage,processing,capture);
 const base=[...platformActions[key],...optionalActions[key]].filter(a=>stageOptionalActionAllowed(snapshot,stage,processing,a,capture));
 const allowed=base.filter(a=>!(a==="record_evidence"&&!research||a==="resolve_change"&&p?.meetingPolicy?.allowVoiceDraftChanges!==true||a==="request_stage_extension"&&(p?.meetingPolicy?.pitchMaxExtensions===0||(snapshot as {timingTrial?:string})?.timingTrial==="bounded-turn-v2")));
 if(stage==="pitch"&&processing==="idle"&&ctx?.extensionDecision){
  // Already acquired evidence can be recorded while the spoken offer is pending,
  // but once the decision is displayed only state/rubric reads are permitted.
  return allowed.filter(a=>a==="get_session_state"||a==="get_evaluation_rubric"||ctx.extensionDecision?.state==="reserved"&&a==="record_evidence");
 }
 if(stage==="pitch"&&processing==="idle"&&(context as {pitchBoundaryReason?:unknown}|null)?.pitchBoundaryReason)return allowed.filter(a=>a!=="request_stage_extension");
 if(stage==="verdict"&&processing==="idle"&&e?.phase==="challenge"&&e.challenge&&ep?.allowResearch&&research&&allowed.includes("get_session_state"))return [...allowed,"record_evidence"];
 return allowed;
}
export function runtimeStageInstruction(snapshot:unknown,stage:string,processing:string,context:unknown){
 const capture=stage==="pitch"&&processing==="initial_assessment"&&(context as {pitchCapturePending?:boolean}|null)?.pitchCapturePending===true;
 if(capture)return "PITCH CAPTURE ONLY. Internal operation; no conversational response or new research. Freeze bounded user observations, preserve uncertainty. Allowed tools: "+runtimeStageActions(snapshot,stage,processing,context).join(", ")+ ".";
 return stageInstruction(pinnedStagePlan(snapshot),stageKey(stage,processing,capture),capture,runtimeStageActions(snapshot,stage,processing,context));
}
