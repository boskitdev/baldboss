"use server";
import {requireUser} from "@/common/server/auth";
import {createReportShare,revokeReportShare} from "@/modules/reports/access.server";
import {revalidatePath} from "next/cache";
export async function createShare(session:string,days:7|30|null,confirmed:boolean){const u=await requireUser();if(confirmed!==true)throw Error("Sharing confirmation required");const token=await createReportShare(u.id,session,days);revalidatePath("/dashboard/meetings/"+session);return token;}
export async function revokeShare(session:string,id:string){const u=await requireUser();await revokeReportShare(u.id,session,id);revalidatePath("/dashboard/meetings/"+session);}
