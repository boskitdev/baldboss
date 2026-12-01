import "server-only";
import {and,eq,inArray,sql,count} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {appConfig,users,bosses,sessions,usageLedger,auditLogs} from "@/integrations/database/schema";
import {buildBossSnapshot} from "@/modules/bosses/configuration";
import {loadAssignedRubric} from "@/modules/bosses/assigned-rubric.server";
import {calculateReservation,reservationPolicy,settlementDeltas,unfinishedStatuses,type ReservationPolicy} from "./admission";
import {controlledReady,readSupervised,authorizedRegistryRevision,activeReservation,reserveBudgetAvailable,SUPERVISED_RISK_REVISION} from "./controlled-policy";
import {assertDurationCompatible} from "./duration-policy";
import {newClock,pendingAdmissionDeadline} from "./meeting-clock";
import {schedulerLedger,reserveScheduler} from "@/integrations/scheduler/accounting";
import {schedulerCeiling} from "@/integrations/scheduler/accounting.server";
import {publicReleaseReady,publicReservation} from "./public-execution";
import {productionLiveMirror} from "./execution-policy";
import {trialMeetingPolicy} from "./timing-trial";
const inputSchema=z.object({bossId:z.uuid(),admissionKey:z.string().min(16).max(128),brief:z.string().max(16000).optional()}).strict();
function isolated(){return process.env.VERCEL_ENV==="preview"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.BALDBOSS_RUN_DB_TESTS==="1";}
async function reserve(ownerId:string,input:unknown,policy:ReservationPolicy|null,fixture:boolean,controlled=false){
 const v=inputSchema.parse(input);z.uuid().parse(ownerId);if(policy)reservationPolicy.parse(policy);
 return withDatabase(db=>db.transaction(async tx=>{
 const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");
 if(!g||(!fixture&&!controlled&&!publicReleaseReady(g)))throw Error("Live admission disabled: provider safety gate");
 const publicLive=!fixture&&!controlled,live=controlled||publicLive;
 const [u]=await tx.select().from(users).where(eq(users.id,ownerId)).for("update");if(!u||u.status!=="active")throw Error("Account unavailable");
 const supervised=controlled?readSupervised(g.usagePolicy,u.clerkUserId,v.bossId):null;
 if(controlled&&(!supervised||!controlledReady(g.usagePolicy,u.clerkUserId,v.bossId)))throw Error("Controlled test admission unavailable");


 const [previous]=await tx.select().from(sessions).where(and(eq(sessions.userId,ownerId),eq(sessions.admissionKey,v.admissionKey))).for("update");
 if(previous){if(previous.bossId!==v.bossId||previous.initialBrief!==(v.brief??null))throw Error("Idempotency conflict");return previous;}
 if(live){const [unsettled]=await tx.select({id:sessions.id}).from(sessions).where(and(inArray(sessions.budgetPool,["public","reserve"]),sql`${sessions.reconciledAt} IS NULL`)).limit(1);if(unsettled)throw Error("Previous live session unresolved");}
 const [active]=await tx.select({id:sessions.id}).from(sessions).where(and(eq(sessions.userId,ownerId),inArray(sessions.status,[...unfinishedStatuses]))).limit(1);if(active)throw Error("Unfinished session exists");
 const [b]=await tx.select().from(bosses).where(and(eq(bosses.id,v.bossId),controlled?inArray(bosses.status,["draft","published"]):eq(bosses.status,"published"))).for("share");if(!b||!b.rubricVersionId)throw Error("Published Boss required");
 if(publicLive&&g.publicBudgetMicrousd>120000000n)throw Error("Public budget exceeds approved allocation");
 if(publicLive&&(b.researchConfig as {syncStatus?:string;verifiedMapping?:boolean}).syncStatus!=="matched")throw Error("Provider configuration not verified");
 if(publicLive&&((b.researchConfig as {verifiedMapping?:boolean}).verifiedMapping!==true||!b.avatarRef))throw Error("Provider mapping not verified");
 if(controlled&&(g.usagePolicy as {supervisedRoster?:unknown}).supervisedRoster!==undefined&&(b.status!=="published"||(b.researchConfig as {verifiedMapping?:boolean}).verifiedMapping!==true||!b.avatarRef))throw Error("Published verified Boss required");
 if(controlled&&(!authorizedRegistryRevision(g.usagePolicy,b,u.clerkUserId)||(b.researchConfig as {syncStatus?:string}).syncStatus!=="matched"))throw Error("Provider configuration not verified");
 const {rubric}=await loadAssignedRubric(tx,b.rubricVersionId);
 const baseSnapshot=buildBossSnapshot(b,rubric,g.meetingPolicy);
 const actualPolicy=supervised?activeReservation(supervised.mode,process.env.BALDBOSS_TEST_RESERVATION_POLICY,baseSnapshot.meetingPolicy):publicLive?publicReservation(baseSnapshot.meetingPolicy):reservationPolicy.parse(policy);
 const timingTrial=publicLive&&(productionLiveMirror()||process.env.VERCEL_ENV==="preview"&&process.env.VERCEL_GIT_COMMIT_REF==="live-hardening")&&actualPolicy.reserveSeconds>=390;
 const meetingPolicy=timingTrial?trialMeetingPolicy(baseSnapshot.meetingPolicy):baseSnapshot.meetingPolicy;
 const duration=supervised?.mode==="evaluation"||publicLive?assertDurationCompatible(meetingPolicy,actualPolicy):null;
 const [n]=await tx.select({value:count()}).from(sessions).where(inArray(sessions.status,[...unfinishedStatuses]));
 const {seconds,cost:activeCost}=calculateReservation({available:u.grantedSeconds-u.chargedSeconds-u.reservedSeconds,budget:controlled?reserveBudgetAvailable(g.reserveBudgetMicrousd,g.reserveChargedMicrousd,g.reserveReservedMicrousd):g.publicBudgetMicrousd-g.publicChargedMicrousd-g.publicReservedMicrousd,unfinished:n.value,policy:actualPolicy});
 const now=new Date(),clock=live?newClock(seconds):null;
 const outerSeconds=clock?clock.setupSeconds+clock.activeSeconds+clock.outerReserveSeconds:Math.min(seconds,actualPolicy.reserveSeconds);
 const cost=clock?BigInt(Math.ceil(outerSeconds/actualPolicy.billingGranularitySeconds)*actualPolicy.billingGranularitySeconds)*BigInt(actualPolicy.costMicrousdPerSecond):activeCost;
 if(clock&&cost>(controlled?reserveBudgetAvailable(g.reserveBudgetMicrousd,g.reserveChargedMicrousd,g.reserveReservedMicrousd):g.publicBudgetMicrousd-g.publicChargedMicrousd-g.publicReservedMicrousd))throw Error("Insufficient outer financial reserve");
 const expiresAt=clock?pendingAdmissionDeadline(now):new Date(now.getTime()+outerSeconds*1000);
 const pinnedUsage={...g.usagePolicy as Record<string,unknown>};delete pinnedUsage.schedulerAccounting;delete pinnedUsage.supervisedTest;delete pinnedUsage.supervisedRoster;delete pinnedUsage.liveExecution;delete pinnedUsage.stagingHandoff;delete pinnedUsage.publicExecution;
 const snapshot={...baseSnapshot,meetingPolicy:supervised?.mode==="smoke"?{...meetingPolicy,pitchMaxExtensions:0}:meetingPolicy,...(timingTrial?{timingTrial:"bounded-turn-v2",stagePlan:{...baseSnapshot.stagePlan,stages:{...baseSnapshot.stagePlan.stages,pitch:{...baseSnapshot.stagePlan.stages.pitch,behavior:baseSnapshot.stagePlan.stages.pitch.behavior+" Keep spoken replies to at most 30 words and ask one question per turn. On a platform boundary instruction, acknowledge the current discussion, finish your thought and follow the supplied transition or reserved time offer; do not open another subject. If interrupted, address the latest user statement briefly and return to that decision in your own words. The platform opens the visual decision after speech; never claim extra time is granted."},improvement:{...baseSnapshot.stagePlan.stages.improvement,behavior:baseSnapshot.stagePlan.stages.improvement.behavior+" Keep spoken replies to at most 40 words; offer one actionable improvement per turn. On a platform boundary instruction, briefly acknowledge the last point and close the discussion before review. If interrupted, acknowledge the interruption and explain the time constraint naturally. Do not start another topic."}}}}:{}),usagePolicy:pinnedUsage,reservationPolicy:actualPolicy,...(duration?{effectiveDuration:duration}:{}),providerMode:fixture?"isolated-test":"napster",...(publicLive?{executionMode:"public",meetingClock:clock}:{}),...(supervised?{supervisedMode:supervised.mode,supervisedRiskRevision:SUPERVISED_RISK_REVISION,meetingClock:clock}:{})};
 const [s]=await tx.insert(sessions).values({userId:ownerId,bossId:b.id,rubricVersionId:rubric.id,admissionKey:v.admissionKey,initialBrief:v.brief??null,configSnapshot:snapshot,reservedSeconds:seconds,reservedCostMicrousd:cost,budgetPool:controlled?"reserve":"public",expiresAt,contextState:{...(clock?{pendingAdmissionDeadlineAt:expiresAt.toISOString()}:{}),researchCheckpoint:{state:baseSnapshot.boss.research.enabled?"eligible":"not_requested"}}}).returning();
 await tx.insert(usageLedger).values({userId:ownerId,sessionId:s.id,entryType:"reserve",reservedDeltaSeconds:seconds,reservedDeltaMicrousd:cost,budgetPool:controlled?"reserve":"public",idempotencyKey:"reserve:"+s.id,reasonCode:"admission",reason:"Session reservation"});
 await tx.update(users).set({reservedSeconds:sql`${users.reservedSeconds}+${seconds}`,updatedAt:now}).where(eq(users.id,ownerId));
 const scheduler=live?reserveScheduler(schedulerLedger(g.usagePolicy),s.id,schedulerCeiling(),clock?(publicLive||supervised?.mode==="evaluation"?88:56):44):null;
 if(supervised)await tx.insert(auditLogs).values({actorUserId:ownerId,actorType:"system",action:"supervised-admission",resourceType:"session",resourceId:s.id,redactedChanges:{mode:supervised.mode,riskRevision:SUPERVISED_RISK_REVISION,intendedSeconds:seconds,outerSeconds,reservedCostMicrousd:cost.toString()},outcome:"success"});
 await tx.update(appConfig).set(controlled?{usagePolicy:{...g.usagePolicy as object,schedulerAccounting:scheduler},reserveReservedMicrousd:sql`${appConfig.reserveReservedMicrousd}+${cost}`,updatedAt:now}:{...(publicLive?{usagePolicy:{...g.usagePolicy as object,schedulerAccounting:scheduler}}:{}),publicReservedMicrousd:sql`${appConfig.publicReservedMicrousd}+${cost}`,updatedAt:now}).where(eq(appConfig.id,"global"));return s;
 }));
}
// Public admission cannot be enabled by changing an environment variable or DB flag alone.
export async function admitSession(ownerId:string,input:unknown){return reserve(ownerId,input,null,false);}
export async function reserveControlledSession(ownerId:string,input:unknown){return reserve(ownerId,input,null,false,true);}
// No route imports this test entry point; production always rejects it.
export async function reserveIsolatedFixture(ownerId:string,input:unknown,policy:ReservationPolicy){if(!isolated())throw Error("Isolated test required");return reserve(ownerId,input,policy,true);}
export async function settleIsolatedFixture(ownerId:string,sessionId:string,actual:{seconds:number;cost:bigint;closureConfirmed:boolean}){
 if(!isolated())throw Error("Isolated test required");if(!actual.closureConfirmed)throw Error("Closure unresolved; retain reservation");
 return withDatabase(db=>db.transaction(async tx=>{
 const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");
 const [u]=await tx.select().from(users).where(eq(users.id,ownerId)).for("update");
 const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,sessionId),eq(sessions.userId,ownerId))).for("update");
 if(!g||!u||!s||(s.configSnapshot as {providerMode?:string}).providerMode!=="isolated-test")throw Error("Fixture unavailable");
 if(s.reconciledAt){if(s.consumedSeconds!==actual.seconds||s.chargedCostMicrousd!==actual.cost)throw Error("Settlement conflict");return s;}
 if(s.status!=="ending")throw Error("Session must be ending");
 const d=settlementDeltas(s.reservedSeconds,s.reservedCostMicrousd,actual.seconds,actual.cost);if(u.reservedSeconds<d.releaseSeconds||g.publicReservedMicrousd<d.releaseCost)throw Error("Reservation inconsistency");
 const now=new Date();
 if(d.chargeSeconds||d.chargeCost)await tx.insert(usageLedger).values({userId:ownerId,sessionId:s.id,entryType:"charge",chargedDeltaSeconds:d.chargeSeconds,chargedDeltaMicrousd:d.chargeCost,budgetPool:"public",idempotencyKey:"charge:"+s.id,reasonCode:"fixture_settlement",reason:"Isolated test usage"});
 if(d.releaseSeconds||d.releaseCost)await tx.insert(usageLedger).values({userId:ownerId,sessionId:s.id,entryType:"release",reservedDeltaSeconds:-d.releaseSeconds,reservedDeltaMicrousd:-d.releaseCost,budgetPool:"public",idempotencyKey:"release:"+s.id,reasonCode:"fixture_settlement",reason:"Release settled reservation"});
 await tx.update(users).set({reservedSeconds:u.reservedSeconds-d.releaseSeconds,chargedSeconds:u.chargedSeconds+d.chargeSeconds,updatedAt:now}).where(eq(users.id,u.id));
 await tx.update(appConfig).set({publicReservedMicrousd:g.publicReservedMicrousd-d.releaseCost,publicChargedMicrousd:g.publicChargedMicrousd+d.chargeCost,updatedAt:now}).where(eq(appConfig.id,"global"));
 const [done]=await tx.update(sessions).set({status:"completed",reservedSeconds:0,reservedCostMicrousd:0n,consumedSeconds:d.chargeSeconds,chargedCostMicrousd:d.chargeCost,providerClosedAt:now,reconciledAt:now,endedAt:now,rowVersion:s.rowVersion+1}).where(eq(sessions.id,s.id)).returning();return done;
 }));
}
