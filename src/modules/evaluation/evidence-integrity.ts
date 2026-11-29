import type {z} from "zod";
import type {assessmentSchema} from "@/integrations/napster/contracts";
import type {RuntimeRubric} from "./engine";
type Item=z.infer<typeof assessmentSchema>["items"][number];
type Finding={id:string;relatedRubricItemIds:unknown;sourceUrl:string|null;verificationStatus:string};
// Conservative final-stage guard: a new plan or rewritten summary is not new evidence.
// A reported source is not independent verification; the configured criterion still governs sufficiency.
export function protectEvidenceCoverage(items:Item[],rubric:RuntimeRubric,initial:(Pick<Item,"rubricItemId"|"status"|"evidenceIds">&Partial<Pick<Item,"score"|"rationale">>)[],findings:Finding[]){
 return items.map(item=>{
  const criterion=rubric.items.find(c=>c.id===item.rubricItemId);
  const previous=initial.find(c=>c.rubricItemId===item.rubricItemId);
  const policy=criterion?.evidencePolicy as {requireSourceForExternalClaim?:boolean}|undefined;
  if(item.status!=="scored"||!previous||!policy?.requireSourceForExternalClaim||previous.status==="scored"&&(previous.score==null||item.score!<=previous.score))return item;
  const supported=findings.some(f=>item.evidenceIds.includes(f.id)&&!previous.evidenceIds.includes(f.id)&&!!f.sourceUrl&&Array.isArray(f.relatedRubricItemIds)&&f.relatedRubricItemIds.includes(item.rubricItemId));
  if(supported)return item;
  if(previous.status==="scored"&&previous.score!=null)return {...item,score:previous.score,rationale:previous.rationale??"No new criterion-linked source supports an increase.",evidenceIds:previous.evidenceIds};
  return {...item,status:"insufficient_evidence" as const,score:null,rationale:"Previously missing evidence remains unresolved. A proposed or accepted plan does not establish a completed result.",evidenceIds:[]};
 });
}
export function plannedChange(fieldKey:string,before:string|null,after:string){
 if(!/^plan_[a-zA-Z0-9_-]{1,95}$/.test(fieldKey))throw Error("Use a plan_ field for a proposed future action; original facts must remain intact");
 const prefix="Planned improvement (not completed evidence): ";
 if(before!==null&&!before.startsWith(prefix))throw Error("Existing fact cannot be overwritten as a plan");
 return {fieldKey,before,after:after.startsWith(prefix)?after:prefix+after};
}
