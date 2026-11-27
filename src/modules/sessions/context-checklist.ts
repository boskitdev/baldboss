import {z} from "zod";
import type {runtimeRubricSchema} from "@/modules/evaluation/engine";
const context=z.object({key:z.string(),label:z.string(),question:z.string(),essential:z.boolean()});
const states=z.enum(["missing","collected","researching","unknown","not_applicable"]);
export function contextChecklist(rubric:z.infer<typeof runtimeRubricSchema>,state:unknown){
 const stored=z.object({collected:z.record(z.string(),z.string()).optional(),contextStatuses:z.record(z.string(),z.object({state:states,note:z.string()})).optional()}).passthrough().parse(state);
 return rubric.items.flatMap(i=>z.array(context).parse(i.requiredContext).map(c=>{const key=i.id+":"+c.key,s=stored.contextStatuses?.[key],value=stored.collected?.[key];return {key,criterionId:i.id,label:c.label,question:c.question,essential:c.essential,state:s?.state??(value?"collected":"missing"),note:s?.note??value??null};}));
}
