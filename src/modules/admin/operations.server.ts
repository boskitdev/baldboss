import {isLiveNapster,STAGING_PUBLIC_RELEASE_REVISION,publicReservation} from "@/modules/sessions/public-execution";
import {assertDurationCompatible} from "@/modules/sessions/duration-policy";
import {activeReservation} from "@/modules/sessions/controlled-policy";
import {loadAssignedRubric} from "@/modules/bosses/assigned-rubric.server";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
import {inspectAgent,buildBossSnapshot} from "@/modules/bosses/configuration";
import "server-only";
import {ActivationError,activationStep} from "@/modules/sessions/activation-error";
import {stagingDeployment,stagingHandoffVerified,approvedRegistryMapping,STAGING_ORIGIN} from "@/modules/sessions/execution-policy";
import {assertStagingRequest} from "@/modules/sessions/execution-request.server";
import {prepareStagingRouting} from "@/integrations/napster/staging-routing.server";
import {and,eq,inArray,sql,desc} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {appConfig,auditLogs,bosses,sessions,usageLedger,users} from "@/integrations/database/schema";
import {meetingPolicySchema,resolveMeetingPolicy} from "@/config/policies";
import {endControlledSession,stopAllControlled} from "@/modules/sessions/connection.server";
import {schedulerCeiling} from "@/integrations/scheduler/accounting.server";
import {schedulerLedger,schedulerTotals,rolloverScheduler,schedulerActivationAvailable} from "@/integrations/scheduler/accounting";
import {controlledInfrastructureReady,readSupervised,supervisedSchema,SUPERVISED_RISK_REVISION,authorizedTestIdentity} from "@/modules/sessions/controlled-policy";
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];
async function admin(tx:Tx,actor:string){const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");const [u]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(actor))).for("update");if(!g||u?.status!=="active"||u.role!=="admin")throw Error("Administrator required");return g;}
async function log(tx:Tx,actor:string,action:string,type:string,id:string,changes:Record<string,unknown>={},outcome="success"){await tx.insert(auditLogs).values({actorUserId:actor,actorType:"admin",action,resourceType:type,resourceId:id,redactedChanges:changes,outcome});}
export async function grantQuota(actor:string,target:string,seconds:unknown,key:string,reason:unknown){
 const amount=z.number().int().positive().max(86400).parse(seconds),why=z.string().trim().min(1).max(300).parse(reason),idempotencyKey="admin-grant:"+z.uuid().parse(key);z.uuid().parse(target);
 return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [u]=await tx.select().from(users).where(eq(users.id,target)).for("update");if(!u||u.status==="deleted")throw Error("Account unavailable");
 const [prior]=await tx.select().from(usageLedger).where(eq(usageLedger.idempotencyKey,idempotencyKey));
 if(prior){if(prior.userId!==target||prior.grantedDeltaSeconds!==amount||prior.reason!==why||(prior.metadata as {actor?:string}).actor!==actor)throw Error("Grant conflict");return;}
 if(u.grantedSeconds+amount>2147483647)throw Error("Allowance overflow");
 await tx.insert(usageLedger).values({userId:target,entryType:"grant",grantedDeltaSeconds:amount,idempotencyKey,reasonCode:"admin_grant",reason:why,metadata:{actor}});await tx.update(users).set({grantedSeconds:u.grantedSeconds+amount,updatedAt:new Date()}).where(eq(users.id,target));await log(tx,actor,"grant-quota","user",target,{seconds:amount});
 }));
}
export async function setAccountStatus(actor:string,target:string,status:"active"|"blocked"){
 z.uuid().parse(target);z.enum(["active","blocked"]).parse(status);
 const affected=await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [u]=await tx.select().from(users).where(eq(users.id,target)).for("update");if(!u||u.status==="deleted"||u.role==="admin"||actor===target)throw Error("Protected account");if(u.status!==status){await tx.update(users).set({status,updatedAt:new Date()}).where(eq(users.id,target));await log(tx,actor,status==="blocked"?"block":"unblock","user",target,{from:u.status,to:status});}
 return status==="blocked"?(await tx.select().from(sessions).where(and(eq(sessions.userId,target),inArray(sessions.status,["pending","active","disconnected","ending"])))).filter(isLiveNapster):[];}));
 let unresolved=0;for(const r of affected){try{if(!(await endControlledSession(r.id,"account_blocked")).resolved)unresolved++;}catch{unresolved++;}}return {unresolved};
}
export async function terminateAsAdmin(actor:string,id:string){await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [s]=await tx.select().from(sessions).where(eq(sessions.id,z.uuid().parse(id)));if(!s||!isLiveNapster(s))throw Error("No supported live binding");await log(tx,actor,"termination-request","session",id);}));
 let resolved=false;try{resolved=(await endControlledSession(id,"administrator_requested")).resolved;}catch{/* unresolved reservation retained */}
 await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);await log(tx,actor,"termination-result","session",id,{},resolved?"success":"unresolved");}));return {resolved};
}
export async function activateKillSwitch(actor:string){
 await withDatabase(db=>db.transaction(async tx=>{const g=await admin(tx,actor);await tx.update(appConfig).set({liveEnabled:false,usagePolicy:{...g.usagePolicy as object,controlledTestEnabled:false},revision:g.revision+1,updatedAt:new Date()}).where(eq(appConfig.id,"global"));await log(tx,actor,"kill-switch","settings","global",{liveEnabled:false,controlledTestEnabled:false});}));
 const result=await stopAllControlled();await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);await log(tx,actor,"kill-switch-result","settings","global",result,result.resolved===result.total?"success":"unresolved");}));return result;
}
const usageInput=z.object({minimumStartSeconds:z.number().int().positive().max(600).nullable(),finalizationReserveSeconds:z.number().int().positive().max(600).nullable(),maxConcurrentSessionsGlobal:z.number().int().min(1).max(3)}).strict();
export async function saveGlobalSettings(actor:string,input:unknown){const value=z.object({meeting:meetingPolicySchema,usage:usageInput}).strict().parse(input);
 return withDatabase(db=>db.transaction(async tx=>{const g=await admin(tx,actor);if(g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled)throw Error("Disable admissions before editing policies");const all=await tx.select({override:bosses.meetingPolicyOverride}).from(bosses).where(inArray(bosses.status,["draft","published"]));for(const b of all)resolveMeetingPolicy(value.meeting,b.override);
 await tx.update(appConfig).set({meetingPolicy:value.meeting,usagePolicy:{...g.usagePolicy as object,...value.usage},revision:g.revision+1,updatedAt:new Date()}).where(eq(appConfig.id,"global"));await log(tx,actor,"update-policies","settings","global",{revision:g.revision+1});}));
}
export async function enableStagingPublicAdmission(actor:string){
 await assertStagingRequest();if(!controlledInfrastructureReady())throw Error("Infrastructure unavailable");
 return withDatabase(db=>db.transaction(async tx=>{const g=await admin(tx,actor);
 if(!stagingHandoffVerified(g.usagePolicy)||g.publicBudgetMicrousd>120000000n||g.publicBudgetMicrousd<=g.publicChargedMicrousd||g.publicReservedMicrousd!==0n||g.reserveReservedMicrousd!==0n)throw Error("Public allocation unavailable");
 const [unresolved]=await tx.select({id:sessions.id}).from(sessions).where(sql`${sessions.reconciledAt} IS NULL`).limit(1);if(unresolved)throw Error("Unresolved session");
 if(!schedulerActivationAvailable(schedulerLedger(g.usagePolicy),schedulerCeiling(),Math.floor(Date.now()/1000),88))throw Error("Scheduler capacity unavailable");
 const published=await tx.select().from(bosses).where(eq(bosses.status,"published"));if(!published.length)throw Error("No published Boss");
 for(const b of published){if(!b.rubricVersionId||!b.avatarRef||(b.researchConfig as {syncStatus?:string;verifiedMapping?:boolean}).syncStatus!=="matched"||(b.researchConfig as {verifiedMapping?:boolean}).verifiedMapping!==true)throw Error("Unverified published Boss");const assigned=await loadAssignedRubric(tx,b.rubricVersionId);const snapshot=buildBossSnapshot(b,assigned.rubric,g.meetingPolicy);assertDurationCompatible(snapshot.meetingPolicy,publicReservation(snapshot.meetingPolicy));const provider=await getNapsterReadClient().getAgent(b.napsterAgentId);if(inspectAgent({...b,researchConfig:{enabled:(b.researchConfig as {enabled?:boolean}).enabled===true}},provider).researchConfig.syncStatus!=="matched")throw Error("Provider mismatch");await prepareStagingRouting(b.napsterAgentId);}
 await tx.update(appConfig).set({liveEnabled:true,usagePolicy:{...g.usagePolicy as object,controlledTestEnabled:false,publicExecution:{approved:true,revision:STAGING_PUBLIC_RELEASE_REVISION}},revision:g.revision+1,updatedAt:new Date()}).where(eq(appConfig.id,"global"));
 await log(tx,actor,"enable-staging-public-admission","settings","global",{revision:STAGING_PUBLIC_RELEASE_REVISION,origin:STAGING_ORIGIN,publishedBosses:published.length,providerHardBoundVerified:false,maxConcurrent:1});
 }));}
export async function enableControlledAdmission(actor:string,input:unknown){
 await assertStagingRequest();const deployment=stagingDeployment();if(!deployment||!controlledInfrastructureReady())throw new ActivationError("INFRASTRUCTURE_UNAVAILABLE");
 const value=z.object({mode:z.enum(["smoke","evaluation"]),bossId:z.uuid(),clerkId:z.string().min(1).max(200),acceptSmoke:z.boolean(),authorizeFullEvaluation:z.boolean().optional()}).strict().parse(input);
 if(!authorizedTestIdentity(value.clerkId,process.env.BALDBOSS_TEST_CLERK_IDS))throw new ActivationError("IDENTITY_NOT_ALLOWLISTED");
 return activationStep("ACTIVATION_DATABASE",()=>withDatabase(db=>db.transaction(async tx=>{
 const g=await activationStep("ADMIN_DATABASE_LOCK",()=>admin(tx,actor));
 if(g.liveEnabled||!stagingHandoffVerified(g.usagePolicy)||g.reserveBudgetMicrousd>30000000n||g.reserveReservedMicrousd!==0n)throw new ActivationError("HANDOFF_OR_BUDGET");
 const [unresolved]=await tx.select({id:sessions.id}).from(sessions).where(and(eq(sessions.budgetPool,"reserve"),sql`${sessions.reconciledAt} IS NULL`)).limit(1);if(unresolved)throw new ActivationError("PREVIOUS_SESSION_UNRESOLVED");
 const [b]=await tx.select().from(bosses).where(eq(bosses.id,value.bossId));if(!b||!approvedRegistryMapping(b.id,b.napsterAgentId)||!["draft","published"].includes(b.status)||!b.rubricVersionId||(b.researchConfig as {syncStatus?:string}).syncStatus!=="matched")throw new ActivationError("BOSS_MAPPING");
 const ledger=schedulerLedger(g.usagePolicy);if(!schedulerActivationAvailable(ledger,500,Math.floor(Date.now()/1000),value.mode==="evaluation"?88:56))throw new ActivationError("SCHEDULER_CAPACITY");
 let smokeAccepted=false;
 if(value.mode==="evaluation"&&!value.authorizeFullEvaluation){
  const previous=readSupervised(g.usagePolicy);if(!value.acceptSmoke||previous?.clerkId!==value.clerkId||previous?.bossId!==value.bossId)throw new ActivationError("SMOKE_ACCEPTANCE_REQUIRED");
  const [closed]=await tx.select({id:sessions.id}).from(sessions).innerJoin(users,eq(sessions.userId,users.id)).where(and(eq(users.clerkUserId,value.clerkId),eq(sessions.bossId,value.bossId),eq(sessions.budgetPool,"reserve"),eq(sessions.status,"completed"),sql`${sessions.configSnapshot}->>'supervisedMode' = 'smoke' AND ${sessions.providerClosedAt} IS NOT NULL AND ${sessions.reconciledAt} IS NOT NULL`)).orderBy(desc(sessions.endedAt)).limit(1);if(!closed)throw new ActivationError("SMOKE_NOT_SETTLED");
  const [invoked]=await tx.select({id:auditLogs.id}).from(auditLogs).where(and(eq(auditLogs.resourceId,closed.id),eq(auditLogs.resourceType,"session"),eq(auditLogs.action,"provider-tool-invoked"),eq(auditLogs.outcome,"success"))).limit(1);if(!invoked)throw new ActivationError("SMOKE_TOOL_EVIDENCE");smokeAccepted=true;
 }
 const assigned=await loadAssignedRubric(tx,b.rubricVersionId),effective=buildBossSnapshot(b,assigned.rubric,g.meetingPolicy);if(value.mode==="evaluation")try{assertDurationCompatible(effective.meetingPolicy,activeReservation(value.mode,process.env.BALDBOSS_TEST_RESERVATION_POLICY,effective.meetingPolicy));}catch{throw new ActivationError("BOSS_DURATION_EXCEEDS_ALLOWANCE");}
 const provider=await getNapsterReadClient().getAgent(b.napsterAgentId);const verified=inspectAgent({...b,researchConfig:{enabled:(b.researchConfig as {enabled?:boolean}).enabled===true}},provider);if(verified.researchConfig.syncStatus!=="matched")throw new ActivationError("BOSS_MAPPING");
 const routing=await prepareStagingRouting(b.napsterAgentId);
 const supervisedTest=supervisedSchema.parse({binding:{configRevision:b.configRevision,agentId:b.napsterAgentId,rubricVersionId:b.rubricVersionId},mode:value.mode,clerkId:value.clerkId,bossId:value.bossId,riskRevision:SUPERVISED_RISK_REVISION,smokeAccepted,...(value.mode==="evaluation"&&value.authorizeFullEvaluation?{fullEvaluationAuthorized:true}:{})});
 const usage=g.usagePolicy as {supervisedRoster?:{riskRevision:string;bindings:{bossId:string;configRevision:number;agentId:string;rubricVersionId:string}[]}};
 // Reauthorize only the explicitly verified Boss revision in the existing roster, without expanding the allowlist.
 const roster=usage.supervisedRoster&&value.mode==="evaluation"&&value.authorizeFullEvaluation?{...usage.supervisedRoster,bindings:usage.supervisedRoster.bindings.map(binding=>binding.bossId===b.id?{bossId:b.id,configRevision:b.configRevision,agentId:b.napsterAgentId,rubricVersionId:b.rubricVersionId!}:binding)}:undefined;
 await tx.update(appConfig).set({usagePolicy:{...g.usagePolicy as object,controlledTestEnabled:true,supervisedTest,...(roster?{supervisedRoster:roster}:{}),liveExecution:{deployment,origin:STAGING_ORIGIN}},revision:g.revision+1,updatedAt:new Date()}).where(eq(appConfig.id,"global"));
 await log(tx,actor,"enable-supervised-admission","settings","global",{mode:value.mode,bossId:value.bossId,configRevision:b.configRevision,rubricVersionId:b.rubricVersionId,riskRevision:SUPERVISED_RISK_REVISION,smokeAccepted,fullEvaluationAuthorized:value.mode==="evaluation"&&value.authorizeFullEvaluation===true,deployment,routing});
 })));}
export async function checkAccounting(actor:string){return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);
 const result=await tx.execute(sql`with totals as (select user_id,sum(granted_delta_seconds) granted,sum(reserved_delta_seconds) reserved,sum(charged_delta_seconds) charged from usage_ledger group by user_id), pools as (select budget_pool,sum(reserved_delta_microusd) reserved,sum(charged_delta_microusd) charged from usage_ledger group by budget_pool) select (select count(*)::int from users u left join totals t on t.user_id=u.id where u.granted_seconds<>coalesce(t.granted,0) or u.reserved_seconds<>coalesce(t.reserved,0) or u.charged_seconds<>coalesce(t.charged,0)) as user_mismatches,(select count(*)::int from app_config g where g.public_reserved_microusd<>coalesce((select reserved from pools where budget_pool='public'),0) or g.public_charged_microusd<>coalesce((select charged from pools where budget_pool='public'),0) or g.reserve_reserved_microusd<>coalesce((select reserved from pools where budget_pool='reserve'),0) or g.reserve_charged_microusd<>coalesce((select charged from pools where budget_pool='reserve'),0)) as pool_mismatches`);
 return result.rows[0];}));}

// This records an explicit account-meter observation; it never resets or overrides the financial gate.
export async function recordSchedulerBaseline(actor:string,input:unknown){
 await assertStagingRequest();if(!stagingDeployment())throw Error("Staging scheduler only");
 const value=z.object({externalAttempts:z.number().int().min(0).max(500),evidence:z.string().trim().min(12).max(300),exclusive:z.literal(true)}).strict().parse(input);
 return withDatabase(db=>db.transaction(async tx=>{const g=await admin(tx,actor),ledger=schedulerLedger(g.usagePolicy);
 if(g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled)throw Error("Disable admissions before observation");
 if(schedulerTotals(ledger).active||Object.values(ledger.allocations).some(a=>!a.closed))throw Error("Outstanding scheduler workload");
 if(value.externalAttempts<ledger.externalObserved)throw Error("Observation cannot reset consumption");
 ledger.externalObserved=value.externalAttempts;ledger.externalVerified=true;
 await tx.update(appConfig).set({usagePolicy:{...g.usagePolicy as object,schedulerAccounting:ledger},updatedAt:new Date()}).where(eq(appConfig.id,"global"));
 await log(tx,actor,"scheduler-baseline","settings","global",{externalAttempts:value.externalAttempts,evidence:value.evidence,exclusive:true});
 }));}

export async function recordSchedulerRollover(actor:string,input:unknown){
 await assertStagingRequest();if(!stagingDeployment())throw Error("Staging scheduler only");
 const v=z.object({resetAt:z.iso.datetime(),externalAttempts:z.number().int().min(0).max(500),evidence:z.string().trim().min(12).max(300),exclusive:z.literal(true)}).strict().parse(input);
 return withDatabase(db=>db.transaction(async tx=>{
 const g=await admin(tx,actor);if(g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled)throw Error("Disable admissions first");
 const [unresolved]=await tx.select({id:sessions.id}).from(sessions).where(and(eq(sessions.budgetPool,"reserve"),sql`${sessions.reconciledAt} IS NULL`)).limit(1);if(unresolved)throw Error("Unsettled session");
 const previous=schedulerLedger(g.usagePolicy),next=rolloverScheduler(previous,{resetAt:v.resetAt,externalObserved:v.externalAttempts,evidence:v.evidence});
 await tx.update(appConfig).set({usagePolicy:{...g.usagePolicy as object,schedulerAccounting:next},updatedAt:new Date()}).where(eq(appConfig.id,"global"));
 await log(tx,actor,"scheduler-window-rollover","settings","global",{previousWindow:previous.windowId,nextWindow:next.windowId,externalAttempts:v.externalAttempts,evidence:v.evidence});
 }));}
