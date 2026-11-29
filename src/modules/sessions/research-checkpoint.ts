export type ResearchCheckpoint={state:"not_requested"|"eligible"|"requested"|"source_reported"|"finding_without_source"|"findings_recorded"|"unavailable"|"not_needed";query?:string;criterionIds?:string[];updatedAt?:string};
export function researchCheckpoint(value:unknown,enabled=false):ResearchCheckpoint{
 if(value&&typeof value==="object"&&"state" in value&&["not_requested","eligible","requested","source_reported","finding_without_source","findings_recorded","unavailable","not_needed"].includes(String(value.state)))return value as ResearchCheckpoint;
 return {state:enabled?"eligible":"not_requested"};
}
export function finalizeResearchCheckpoint(value:unknown,count:number):ResearchCheckpoint{const r=researchCheckpoint(value);return {...r,state:count>0?["source_reported","finding_without_source"].includes(r.state)?r.state:"findings_recorded":r.state==="requested"||r.state==="eligible"?"unavailable":r.state,updatedAt:new Date().toISOString()};}
export function researchLabel(value:unknown){const r=researchCheckpoint(value);switch(r.state){case "eligible":return "External evidence check pending";case "requested":return "Boss requested research"+(r.query?": "+r.query:"")+" (search execution not yet verified)";case "unavailable":return "External evidence unavailable for this review";case "source_reported":return "Sources recorded — verification pending";case "finding_without_source":return "Finding recorded without a source";case "findings_recorded":return "Findings recorded";case "not_needed":return "External research not needed";default:return "No external findings recorded yet";}}

export function canOfferResearch(value:unknown,stage:string,enabled:boolean){const r=researchCheckpoint(value,enabled);return enabled&&["pitch","improvement"].includes(stage)&&(["eligible","not_requested"].includes(r.state)||stage==="improvement"&&r.state==="unavailable");}
export function researchOpportunity(input:{eligible:boolean;active:boolean;stage:string;processing:boolean;decision:boolean;allowedActions:string[];hasContext:boolean;remainingMs:number}){
 return input.eligible&&input.active&&["pitch","improvement"].includes(input.stage)&&!input.processing&&!input.decision&&input.allowedActions.includes("record_evidence")&&input.allowedActions.includes("update_context")&&input.hasContext&&input.remainingMs>=12000;
}
