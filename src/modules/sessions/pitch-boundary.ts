import type {ExtensionDecision} from "./compact-policy";
export type PitchCaptureSource="manual_done_pitching"|"extension_declined"|"extension_decision_timeout"|"configured_target_reached"|"protected_deadline"|"other_authorized_recovery";
export function pitchCaptureAuthorized(input:{source:PitchCaptureSource;now:number;target:number;hard:number;decision?:ExtensionDecision|null;decisionId?:string;hasFacts:boolean;boundaryChecked:boolean}){
 const {source,now,target,hard,decision,decisionId}=input;
 if(source==="extension_declined")return !!decision&&decision.state==="awaiting"&&decision.id===decisionId&&now<Date.parse(decision.decisionDeadline);
 if(source==="extension_decision_timeout")return !!decision&&decision.id===decisionId&&now>=Date.parse(decision.decisionDeadline);
 if(source==="other_authorized_recovery")return !!decision&&decision.id===decisionId&&decision.state==="reserved"&&now>=Date.parse(decision.warningDeadline??"")&&now+((decision.decisionSeconds??15)*1000)>Date.parse(decision.decisionDeadline);
 if(decision)return false;
 if(source==="manual_done_pitching")return input.hasFacts&&now<hard;
 if(source==="configured_target_reached")return input.boundaryChecked&&Number.isFinite(target)&&now>=target&&now<hard;
 return source==="protected_deadline"&&Number.isFinite(hard)&&now>=hard;
}
export type ExtensionRejection="context_complete"|"insufficient_account_allowance"|"insufficient_protected_time"|"extension_limit_reached"|"scheduler_capacity_unavailable"|"financial_reservation_unavailable"|"invalid_stage_or_stale_decision"|"extension_not_configured";
export const extensionMessages:Record<ExtensionRejection,string>={
 context_complete:"Enough context has been collected for review.",
 insufficient_account_allowance:"Your remaining meeting allowance cannot cover extra time.",
 insufficient_protected_time:"There is not enough protected time for an extension.",
 extension_limit_reached:"The configured extension limit has been reached.",
 scheduler_capacity_unavailable:"Extra time is unavailable because deadline protection cannot be reserved.",
 financial_reservation_unavailable:"Extra time is unavailable within the reserved meeting budget.",
 invalid_stage_or_stale_decision:"The meeting has moved on. The time offer is no longer available.",
 extension_not_configured:"Extra Pitch time is not enabled for this meeting."
};
export function pitchWarningAt(target:number,hard:number,warningSeconds:number){return Math.max(0,Math.min(hard,target)-warningSeconds*1000);}
