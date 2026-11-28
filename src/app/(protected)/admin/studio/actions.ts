"use server";
import {inspectBossTools} from "@/modules/admin/boss-tools.server";
import type {ToolInspection} from "@/modules/admin/boss-tools";
import {requireUser} from "@/common/server/auth";
import {saveCriterion,publishCriterion,saveRubric,publishRubric,archiveDefinition,saveBoss,changeBossStatus,synchronizeBoss} from "@/modules/admin/studio.server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
const namespace=z.enum(["criteria","rubrics","bosses"]);
export type StudioState={error?:string;success?:string;tools?:ToolInspection};
export async function studioAction(_:StudioState,form:FormData):Promise<StudioState>{
 const actor=await requireUser();if(actor.role!=="admin")return {error:"Administrator required"};
 try{
 const type=namespace.parse(form.get("namespace")),op=z.enum(["save","publish","archive","default","sync","inspect-tools"]).parse(form.get("operation"));
 const id=z.uuid().optional().parse(form.get("id")||undefined),draftId=z.uuid().optional().parse(form.get("draftId")||undefined);
 if(op==="inspect-tools"){if(type!=="bosses"||!id)throw Error("Missing Boss");return {tools:await inspectBossTools(actor.id,id)};}
 if(op==="save"){const raw=z.string().max(100000).parse(form.get("configuration"));const parsed=JSON.parse(raw);const data={...parsed,slug:form.get("slug")};if(type==="criteria")await saveCriterion(actor.id,data,id,draftId);else if(type==="rubrics")await saveRubric(actor.id,data,id,draftId);else await saveBoss(actor.id,data,id);}
 else{if(!id)throw Error("Missing selection");if(type==="bosses"){if(op==="sync")await synchronizeBoss(actor.id,id);else await changeBossStatus(actor.id,id,op==="default"?"default":op);}else if(op==="archive")await archiveDefinition(actor.id,type,id);else if(op==="publish"&&draftId){if(type==="criteria")await publishCriterion(actor.id,id,draftId);else await publishRubric(actor.id,id,draftId);}else throw Error("Invalid operation");}
 revalidatePath("/admin/studio/"+type);revalidatePath("/");return {success:"Saved."};
 }catch(e){if(form.get("operation")==="inspect-tools")return {error:"Provider tools could not be verified. Check the saved mapping and provider availability, then retry."};return {error:e instanceof z.ZodError?e.issues.map(i=>i.path.join(".")+": "+i.message).join("; "):"Operation rejected. Check configuration, unique slug, references, or provider readiness."};}
}
