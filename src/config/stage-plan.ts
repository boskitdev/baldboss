import {z} from "zod";
export const stageKeys=["pitch","initial_assessment","improvement","final_assessment","verdict"] as const;
export type StageKey=typeof stageKeys[number];
const text=z.string().trim().min(1).max(3000);
export const researchRequirementSchema=z.object({requirement:z.enum(["disabled","optional","required"]),timing:z.enum(["when_identified","before_assessment"]),criterionVersionIds:z.array(z.uuid()).max(100),maxSeconds:z.number().int().min(5).max(120),maxAttempts:z.number().int().min(1).max(3),minimumSources:z.number().int().min(1).max(10),failure:z.enum(["continue","stop"]),repeatWhen:z.enum(["always","insufficient_or_changed"])}).strict();
export type ResearchRequirement=z.infer<typeof researchRequirementSchema>;
export const defaultResearchRequirement:ResearchRequirement={requirement:"optional",timing:"before_assessment",criterionVersionIds:[],maxSeconds:20,maxAttempts:1,minimumSources:1,failure:"continue",repeatWhen:"insufficient_or_changed"};
const stageSchema=z.object({displayName:z.string().trim().min(1).max(80),intent:text,behavior:text,collection:text,research:text,researchCheckpoint:researchRequirementSchema.optional(),expectedOutput:text,turnTaking:text,missingInformation:text,recovery:text,transition:text,focus:z.enum(["all","missing","priority","selected"]),criterionVersionIds:z.array(z.uuid()).max(100),optionalActions:z.array(z.enum(["update_context","record_evidence","request_stage_extension","propose_change","resolve_change","focus_review_panel"])).max(6)}).strict().refine(v=>new Set(v.criterionVersionIds).size===v.criterionVersionIds.length&&new Set(v.optionalActions).size===v.optionalActions.length,"Duplicate selection");
export const stagePlanSchema=z.object({version:z.literal(1),stages:z.object({pitch:stageSchema,initial_assessment:stageSchema,improvement:stageSchema,final_assessment:stageSchema,verdict:stageSchema}).strict()}).strict();
export type StagePlan=z.infer<typeof stagePlanSchema>;
export const optionalActions:Record<StageKey,readonly string[]>={pitch:["update_context","record_evidence","request_stage_extension","focus_review_panel"],initial_assessment:[],improvement:["update_context","record_evidence","propose_change","resolve_change","focus_review_panel"],final_assessment:[],verdict:["focus_review_panel"]};
export const platformActions:Record<StageKey,readonly string[]>={pitch:["get_session_state","get_evaluation_rubric","request_stage_transition","set_session_title"],initial_assessment:["get_session_state","get_evaluation_rubric","submit_assessment"],improvement:["get_session_state","get_evaluation_rubric","request_stage_transition","set_session_title"],final_assessment:["get_session_state","get_evaluation_rubric","submit_assessment"],verdict:["get_session_state","get_evaluation_rubric","finalize_review"]};
// Inherited generic defaults; persisted Boss overrides are authoritative for future meetings.
export function defaultStagePlan():StagePlan{
 const common={collection:"Use the assigned criteria and their context requirements; avoid redundant questions.",research:"Investigate material uncertainty only when enabled and within protected time. Record actual sources.",turnTaking:"Listen through natural pauses; acknowledge the current thought and avoid talking over the user.",missingInformation:"Distinguish facts, assumptions and plans. Mark missing evidence honestly.",recovery:"Continue with available information or use the protected server fallback; never invent a result.",criterionVersionIds:[] as string[]};
 return stagePlanSchema.parse({version:1,stages:{
 pitch:{...common,displayName:"The Pitch",intent:"Understand the original proposal and collect relevant context.",behavior:"Invite the user to explain the idea, acknowledge their answers and clarify important gaps without premature criticism.",expectedOutput:"A factual working proposal and context.",transition:"Explicit completion, declined extension or protected boundary; capture original before scoring.",focus:"missing",optionalActions:optionalActions.pitch},
 initial_assessment:{...common,displayName:"Reviewing your idea",intent:"Evaluate the original against every pinned criterion.",behavior:"Evaluate silently; use the configured scoring anchors and evidence rules.",expectedOutput:"Validated initial assessment and coverage.",transition:"Validated meaningful assessment, or bounded incomplete review.",focus:"all",optionalActions:optionalActions.initial_assessment},
 improvement:{...common,displayName:"Roast & Improve",intent:"Discuss material weaknesses and practical improvements.",behavior:"Use the rubric improvement strategy; address user questions and propose reversible plans without rewriting facts.",expectedOutput:"Accepted changes and evidence kept separate from the original.",transition:"Explicit completion or protected boundary; freeze accepted revisions.",focus:"priority",optionalActions:optionalActions.improvement},
 final_assessment:{...common,displayName:"Reviewing your improvements",intent:"Reassess the revised proposal with the same pinned rubric.",behavior:"Evaluate silently; do not treat planned validation as completed evidence.",expectedOutput:"Validated final assessment, comparison and immutable report.",transition:"Validated final assessment or bounded incomplete result.",focus:"all",optionalActions:[]},
 verdict:{...common,displayName:"The Verdict",intent:"Explain the meaning of the official evaluation and useful next steps.",behavior:"Explain results naturally in the configured persona; do not read raw scores or enum codes aloud.",expectedOutput:"Understandable conclusion based on the official report.",transition:"User ends or the protected verdict boundary arrives.",focus:"all",optionalActions:optionalActions.verdict}
 }});
}
// v1 saved before the freeze-boundary correction advertised research during initial scoring.
// Normalize that single historical inconsistency on read, never accept it in a new write.
export function normalizeLegacyStagePlan(p:StagePlan):StagePlan{
 return {...p,stages:{...p.stages,initial_assessment:{...p.stages.initial_assessment,optionalActions:p.stages.initial_assessment.optionalActions.filter(a=>a!=="record_evidence")}}};
}
export function resolveStagePlan(value:unknown,items:{criterionVersionId:string}[],historical=false):StagePlan{
 const parsed=value===undefined?defaultStagePlan():stagePlanSchema.parse(value);
 const p=historical?normalizeLegacyStagePlan(parsed):parsed;
 for(const key of stageKeys){const s=p.stages[key];if(s.optionalActions.some(a=>!optionalActions[key].includes(a)))throw Error("Action unavailable in "+key);
 if(s.researchCheckpoint&&(key!=="pitch"&&key!=="improvement"||s.researchCheckpoint.criterionVersionIds.some(id=>!items.some(i=>i.criterionVersionId===id))||new Set(s.researchCheckpoint.criterionVersionIds).size!==s.researchCheckpoint.criterionVersionIds.length||s.researchCheckpoint.requirement==="required"&&!s.optionalActions.includes("record_evidence")))throw Error("Invalid research checkpoint configuration in "+key);
 if(s.criterionVersionIds.some(id=>!items.some(i=>i.criterionVersionId===id)))throw Error("Stage focus references an unassigned criterion");
 if((key==="initial_assessment"||key==="final_assessment")&&(s.focus!=="all"||s.criterionVersionIds.length))throw Error("Official assessments must cover the full pinned rubric");
 if(s.focus==="selected"&&!s.criterionVersionIds.length)throw Error("Select at least one criterion");if(s.focus!=="selected"&&s.criterionVersionIds.length)throw Error("Criterion selection requires selected focus");}
 return p;
}
export function stageKey(stage:string,processing:string,capture=false):StageKey{return capture&&stage==="pitch"?"pitch":processing==="initial_assessment"||processing==="final_assessment"?processing:stage==="improvement"||stage==="verdict"?stage:"pitch";}
export function pinnedStagePlan(snapshot:unknown){const raw=(snapshot as {stagePlan?:unknown})?.stagePlan;return normalizeLegacyStagePlan(raw===undefined?defaultStagePlan():stagePlanSchema.parse(raw));}
export function stageInstruction(plan:StagePlan,key:StageKey,capture=false,allowedActions?:readonly string[]){const s=plan.stages[key];return "Configured stage "+s.displayName+": "+JSON.stringify({intent:s.intent,behavior:s.behavior,collection:s.collection,research:s.research,researchCheckpoint:s.researchCheckpoint,expectedOutput:s.expectedOutput,turnTaking:s.turnTaking,missingInformation:s.missingInformation,recovery:s.recovery,transition:s.transition,focus:s.focus,criterionVersionIds:s.criterionVersionIds,allowedActions:allowedActions??(capture?["get_session_state","get_evaluation_rubric","request_stage_transition",...(s.optionalActions.includes("record_evidence")?["record_evidence"]:[])]:[...platformActions[key],...s.optionalActions])});}
export function stageOptionalActionAllowed(snapshot:unknown,stage:string,processing:string,action:string,capture=false){
 const raw=(snapshot as {stagePlan?:unknown})?.stagePlan;
 // Pre-stage-plan snapshots use explicit historical defaults; malformed new snapshots fail closed.
 const parsed=raw===undefined?{success:true as const,data:defaultStagePlan()}:stagePlanSchema.safeParse(raw);
 if(!parsed.success)return false;
 const key=stageKey(stage,processing,capture),p=normalizeLegacyStagePlan(parsed.data);
 if(capture&&stage==="pitch")return ["get_session_state","get_evaluation_rubric","request_stage_transition"].includes(action)||action==="record_evidence"&&p.stages.pitch.optionalActions.includes("record_evidence");
 return platformActions[key].some(a=>a===action||a.startsWith(action+" ("))||(p.stages[key].optionalActions as string[]).includes(action)&&optionalActions[key].includes(action);
}
