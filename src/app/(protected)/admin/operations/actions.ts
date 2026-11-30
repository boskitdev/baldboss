"use server";
import {activationDiagnostic} from "@/modules/sessions/activation-error";
import {assertStagingRequest} from "@/modules/sessions/execution-request.server";
import {requireUser} from "@/common/server/auth";
import {grantQuota,setAccountStatus,terminateAsAdmin,activateKillSwitch,saveGlobalSettings,enableStagingPublicAdmission,enableControlledAdmission,recordSchedulerBaseline,recordSchedulerRollover} from "@/modules/admin/operations.server";
import {reconcileSchedulerOperations} from "@/integrations/scheduler/accounting.server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
export type OperationState={success?:string;error?:string};
export async function operationAction(_:OperationState,form:FormData):Promise<OperationState>{const u=await requireUser();if(u.role!=="admin")return {error:"Administrator required"};try{
 const operation=z.enum(["grant","block","unblock","terminate","kill","settings","enable-staging-public","enable-controlled","scheduler-reconcile","scheduler-baseline","scheduler-rollover"]).parse(form.get("operation"));
 let success="Saved.";
 if(operation==="grant")await grantQuota(u.id,String(form.get("id")),Number(form.get("seconds")),String(form.get("key")),form.get("reason"));
 else if(operation==="block"||operation==="unblock"){const r=await setAccountStatus(u.id,String(form.get("id")),operation==="block"?"blocked":"active");success=r.unresolved?"Account updated; closure unresolved for "+r.unresolved+" session(s).":"Account updated.";}
 else if(operation==="terminate"){const r=await terminateAsAdmin(u.id,String(form.get("id")));success=r.resolved?"Termination reconciled.":"Closure unresolved; reservation retained.";}
 else if(operation==="kill"){const r=await activateKillSwitch(u.id);success="Admission disabled. Resolved "+r.resolved+" of "+r.total+" controlled sessions.";}
 else if(operation==="scheduler-rollover"){await recordSchedulerRollover(u.id,{resetAt:form.get("resetAt"),externalAttempts:Number(form.get("externalAttempts")),evidence:form.get("evidence"),exclusive:form.get("exclusive")==="on"});success="Provider-reset observation recorded; prior window archived.";}
 else if(operation==="scheduler-baseline"){await recordSchedulerBaseline(u.id,{externalAttempts:Number(form.get("externalAttempts")),evidence:form.get("evidence"),exclusive:form.get("exclusive")==="on"});success="Observation recorded without quota reset.";}
 else if(operation==="scheduler-reconcile"){await assertStagingRequest();const r=await reconcileSchedulerOperations();success="Scheduler reconciled "+r.resolved+" of "+r.checked+" operations; uncertain capacity retained.";}
 else if(operation==="enable-staging-public"){await enableStagingPublicAdmission(u.id);success="Published Bosses are live on this staging site.";}
 else if(operation==="enable-controlled")await enableControlledAdmission(u.id,{mode:form.get("mode"),bossId:form.get("bossId"),clerkId:form.get("clerkId"),acceptSmoke:form.get("acceptSmoke")==="on",authorizeFullEvaluation:form.get("authorizeFullEvaluation")==="on"});
 else if(operation==="settings"){await saveGlobalSettings(u.id,JSON.parse(z.string().max(10000).parse(form.get("configuration"))));}
 revalidatePath("/admin","layout");return {success};
 }catch(error){if(form.get("operation")==="enable-controlled"){const diagnostic=activationDiagnostic(error);console.warn("BALDBOSS_ACTIVATION_REJECTED",JSON.stringify(diagnostic));return {error:"Activation rejected: "+diagnostic.code+(diagnostic.statuses?" (HTTP "+diagnostic.statuses.join(", ")+")":"")+". No new connection authorized."};}return {error:"Operation rejected. Verify permission, configuration and session state."};}}
