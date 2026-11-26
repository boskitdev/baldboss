"use server";
import {requireUser} from "@/common/server/auth";
import {saveCriterion,publishCriterion,saveRubric,publishRubric,archiveDefinition,saveBoss,changeBossStatus,synchronizeBoss} from "@/modules/admin/studio.server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
const namespace=z.enum(["criteria","rubrics","bosses"]);
export type StudioState={error?:string;success?:string};
export async function studioAction(_:StudioState,form:FormData):Promise<StudioState>{
 const actor=await requireUser();if(actor.role!=="admin")return {error:"Administrator required"};
 try{
 const type=namespace.parse(form.get("namespace")),op=z.enum(["save","publish","archive","default","sync"]).parse(form.get("operation"));
 const id=z.uuid().optional().parse(form.get("id")||undefined),draftId=z.uuid().optional().parse(form.get("draftId")||undefined);
 if(op==="save"){const raw=z.string().max(100000).parse(form.get("configuration"));const parsed=JSON.parse(raw);const data={...parsed,slug:form.get("slug")};if(type==="criteria")await saveCriterion(actor.id,data,id,draftId);else if(type==="rubrics")await saveRubric(actor.id,data,id,draftId);else await saveBoss(actor.id,data,id);}
 else{if(!id)throw Error("Missing selection");if(type==="bosses"){if(op==="sync")await synchronizeBoss(actor.id,id);else await changeBossStatus(actor.id,id,op==="default"?"default":op);}else if(op==="archive")await archiveDefinition(actor.id,type,id);else if(op==="publish"&&draftId){if(type==="criteria")await publishCriterion(actor.id,id,draftId);else await publishRubric(actor.id,id,draftId);}else throw Error("Invalid operation");}
 revalidatePath("/admin/studio/"+type);revalidatePath("/");return {success:"Saved."};
 }catch(e){return {error:e instanceof z.ZodError?e.issues.map(i=>i.path.join(".")+": "+i.message).join("; "):"Operation rejected. Check configuration, unique slug, references, or provider readiness."};}
}
