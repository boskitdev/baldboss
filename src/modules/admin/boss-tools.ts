import {toolRegistry} from "@/integrations/napster/tool-contracts";
import {stageKeys,platformActions,type StagePlan} from "@/config/stage-plan";
export type BossToolName=keyof typeof toolRegistry;
export const toolDescriptions:Record<BossToolName,{title:string;description:string;condition?:string}>={
 set_session_title:{title:"Set session title",description:"Persist a concise description of the identified idea, without a new response."},
 get_session_state:{title:"Read meeting state",description:"Read current round, deadlines, captured context, evidence, assessments and working changes."},
 get_evaluation_rubric:{title:"Read evaluation rubric",description:"Read the exact pinned criteria, weights, scoring anchors and evidence rules."},
 update_context:{title:"Collect context",description:"Save relevant information or mark a rubric context field missing, unknown, not applicable or researching.",condition:"Active conversation; known rubric context field."},
 record_evidence:{title:"Record research evidence",description:"Store a finding with related criterion IDs and source details. Does not independently verify a source.",condition:"Research enabled; Pitch/Improvement before freeze, pending original capture, or an authorized challenge discussion. Never during scoring."},
 request_stage_transition:{title:"Request stage transition",description:"Save a Pitch candidate or freeze the original/revised proposal at an eligible boundary.",condition:"Server controls transitions; Pitch capture or Improvement completion."},
 request_stage_extension:{title:"Offer additional pitch time",description:"Request an extension offer; never grants time directly.",condition:"User must explicitly choose; protected remaining time and extension limit apply."},
 submit_assessment:{title:"Submit assessment",description:"Submit criterion scores, rationale and evidence references for server validation and weighted scoring.",condition:"Matching assessment phase and frozen proposal required."},
 propose_change:{title:"Propose an improvement",description:"Suggest a reversible future plan without rewriting original facts.",condition:"Improvement; valid plan field and rubric references."},
 resolve_change:{title:"Resolve a proposed change",description:"Record clear spoken acceptance or rejection of a pending reversible plan.",condition:"Voice draft decisions enabled; explicit decision and matching pending contribution."},
 finalize_review:{title:"Read final result",description:"Read the current official result; process a clear finish, challenge or justified reassessment request when enabled.",condition:"Verdict and pinned ending policy; protected allowance and actual user decision required."},
 focus_review_panel:{title:"Request criterion focus",description:"Return a validated criterion ID for review focus; this is not confirmation of a UI change.",condition:"A criterion in the pinned rubric is required."}
};
export type ToolInspection={bossId:string;revision:number;checkedAt:string;attached:BossToolName[];unreadable:number;unrecognized:number;total:number;nativeSearch:boolean|null};
export function isBossTool(name:string):name is BossToolName{return Object.hasOwn(toolRegistry,name);}
export function buildToolInspection(bossId:string,revision:number,functions:{id:string;name:string;flow:string}[],total:number,nativeSearch:boolean|null):ToolInspection{
 const attached=[...new Set(functions.filter(f=>f.flow==="explicit"&&isBossTool(f.name)).map(f=>f.name as BossToolName))];
 return {bossId,revision,checkedAt:new Date().toISOString(),attached,total,unreadable:Math.max(0,total-functions.length),unrecognized:functions.filter(f=>f.flow!=="explicit"||!isBossTool(f.name)).length,nativeSearch};
}
export function configuredTools(plan:StagePlan,policy:{allowVoiceDraftChanges?:boolean;pitchMaxExtensions:number;endingPolicy?:{enabled:boolean;challengesEnabled:boolean;allowResearch:boolean;maxChallenges:number}},research:boolean){
 return (Object.keys(toolRegistry) as BossToolName[]).map(name=>{
 const stages=stageKeys.filter(key=>platformActions[key].some(a=>a===name||a.startsWith(name+" ("))||(plan.stages[key].optionalActions as string[]).includes(name)).map(key=>({key,label:plan.stages[key].displayName,optional:!platformActions[key].some(a=>a===name||a.startsWith(name+" ("))}));
 if(name==="record_evidence"&&research&&policy.endingPolicy?.enabled&&policy.endingPolicy.challengesEnabled&&policy.endingPolicy.maxChallenges>0&&policy.endingPolicy.allowResearch)stages.push({key:"verdict",label:"Accepted challenge only",optional:true});
 const blocked=name==="record_evidence"&&!research?"Native research disabled":name==="resolve_change"&&!policy.allowVoiceDraftChanges?"Spoken draft decisions disabled":name==="request_stage_extension"&&policy.pitchMaxExtensions===0?"Pitch extensions disabled":null;
 return {name,...toolDescriptions[name],stages,blocked};
 });
}
