import {expect,it,vi} from "vitest";
import {randomUUID} from "node:crypto";
import {eq,and} from "drizzle-orm";
vi.mock("server-only",()=>({}));
const m=vi.hoisted(()=>({jobs:[] as {sessionId:string;generation:string;deadline:number;tickAt?:number}[],failTick:false,slowAgent:false,agent:null as any,provider:new Map<string,any>(),creates:0,closeCalls:0,publicRelease:false,agentIds:[] as string[]}));
vi.mock("../../src/modules/sessions/controlled-policy",async original=>({...await original<typeof import("../../src/modules/sessions/controlled-policy")>(),controlledReady:()=>true,readSupervised:()=>({mode:"evaluation"}),authorizedRegistryRevision:()=>true,supervisedSnapshotAllowed:()=>true}));
vi.mock("../../src/modules/sessions/public-execution",async original=>{const x=await original<typeof import("../../src/modules/sessions/public-execution")>();return {...x,publicReleaseReady:(g:any)=>m.publicRelease&&g?.liveEnabled===true,executionAllowed:(g:any,u:any,s:any)=>s.budgetPool==="public"?m.publicRelease&&g.liveEnabled&&u.status==="active"&&x.isLiveNapster(s):x.executionAllowed(g,u,s)};});
vi.mock("../../src/integrations/scheduler/qstash",async original=>({...await original<typeof import("../../src/integrations/scheduler/qstash")>(),scheduleDeadline:vi.fn(async(job:any)=>{m.jobs.push(job);if(m.failTick&&job.tickAt){m.failTick=false;throw Error("fixture publish failure");}return "fixture-"+randomUUID();})}));
vi.mock("../../src/integrations/napster/client.server",()=>({getNapsterReadClient:()=>({
 listSessions:async()=>({items:[...m.provider.values()],totalCount:m.provider.size}),
 getAgent:async()=>{if(m.slowAgent){m.slowAgent=false;vi.setSystemTime(Date.now()+31000);}return m.agent;},
 createConnection:async(_agent:string,session:string)=>{m.creates++;m.agentIds.push(_agent);const id="fixture-watchdog-"+randomUUID();m.provider.set(id,{id,status:"started",startedAt:Math.floor(Date.now()/1000),tags:{baldbossSession:session}});return {token:"fixture",connection:{id}};},
 getSession:async(id:string)=>m.provider.get(id),
 terminateAndInspect:async(id:string)=>{m.closeCalls++;const p=m.provider.get(id);if(!p)throw Error("fixture missing");if(p.status==="closed"||p.status==="failed")return p;const closed={...p,status:"closed",closedAt:Math.floor(Date.now()/1000),cost:0};m.provider.set(id,closed);return closed;}
})}));
import {getDatabase} from "../../src/integrations/database/client.server";
import {appConfig,bosses,users,sessions,usageLedger} from "../../src/integrations/database/schema";
import {admitSession,reserveControlledSession,settleIsolatedFixture} from "../../src/modules/sessions/admission.server";
import {protectPendingAdmission,issueControlledConnection,confirmControlledReady,endControlledSession,cleanupExpiredUnboundAdmissions} from "../../src/modules/sessions/connection.server";
import {runStageWatchdog} from "../../src/modules/sessions/stage-worker.server";
import {freezeRevision} from "../../src/modules/sessions/lifecycle.server";
import {stageBoundaryJob} from "../../src/integrations/scheduler/qstash";
import {meetingTiming,pendingAdmissionAt} from "../../src/modules/sessions/meeting-clock";
import {compactMeetingPolicy} from "../../src/modules/sessions/compact-policy";
import {defaultEndingPolicy} from "../../src/config/ending-policy";
import {schedulerLedger} from "../../src/integrations/scheduler/accounting";
const isolated=process.env.VERCEL_ENV==="preview"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.BALDBOSS_RUN_DB_TESTS==="1"&&!!process.env.DATABASE_URL;
it.skipIf(!isolated)("real isolated Neon admission, waiting expiry, one-shot setup, readiness and termination; mocked provider/scheduler only",async()=>{
 const db=getDatabase(),tag=randomUUID();
 // Recover only the known expired synthetic fixture from the old isolated run.
 const [stale]=await db.select().from(sessions).where(eq(sessions.id,"1b285817-063c-478e-8e15-f70434c573e8"));
 if(stale&&!stale.reconciledAt){
  const [fixtureOwner]=await db.select().from(users).where(eq(users.id,stale.userId));
  expect(stale.configSnapshot).toMatchObject({providerMode:"isolated-test"});
  expect(stale.budgetPool).toBe("public");expect(stale.providerConnectionId).toBe("fixture-connection-cb4e7a0c-580b-41a3-a413-07607acd3255");
  expect(fixtureOwner.clerkUserId).toBe("fixture-owner-cb4e7a0c-580b-41a3-a413-07607acd3255");
  expect(stale.reservedSeconds).toBe(180);expect(stale.reservedCostMicrousd).toBe(180000n);
  // The normal active transition rejects expired sessions. This is test-only recovery.
  if(stale.status==="active"){const changed=await db.update(sessions).set({status:"ending",processingState:"finalizing",terminationReason:"expired_synthetic_fixture",rowVersion:stale.rowVersion+1}).where(and(eq(sessions.id,stale.id),eq(sessions.rowVersion,stale.rowVersion),eq(sessions.status,"active"))).returning();expect(changed).toHaveLength(1);}
  await settleIsolatedFixture(stale.userId,stale.id,{seconds:0,cost:0n,closureConfirmed:true});
  console.log("BALDBOSS_EXPIRED_SYNTHETIC_FIXTURE_RELEASED");
 }
 const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 const [seed]=await db.select().from(bosses).where(eq(bosses.id,"42adc270-2813-4785-a705-e758f44252bd"));expect(seed?.rubricVersionId).toBeTruthy();
 const [owner]=await db.insert(users).values({clerkUserId:"preconnect-fixture-"+tag,grantedSeconds:2000}).returning();
 const [boss]=await db.insert(bosses).values({slug:"preconnect-fixture-"+tag,displayName:"Preconnect synthetic",description:"Isolated fixture",specialization:"Test",napsterAgentId:"fixture-agent-"+tag,avatarRef:"fixture-avatar",personaInstructions:"Fixture persona",rubricVersionId:seed.rubricVersionId,researchConfig:{enabled:false,syncStatus:"matched",providerVoiceId:"fixture-voice"},meetingPolicyOverride:{...compactMeetingPolicy,endingPolicy:defaultEndingPolicy},status:"draft"}).returning();
 const initial=schedulerLedger({});initial.externalVerified=true;
 await db.update(appConfig).set({usagePolicy:{...g.usagePolicy as object,schedulerAccounting:initial,controlledTestEnabled:true}}).where(eq(appConfig.id,"global"));
 m.agent={id:boss.napsterAgentId,companionId:boss.avatarRef,voiceId:"fixture-voice",mode:"conversation",useWebSearch:false,disableIdleTimeout:false,providerSettings:{instructions:boss.personaInstructions}};
 const base=Date.now();vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(base);vi.stubEnv("BALDBOSS_TEST_RESERVATION_POLICY",JSON.stringify({minimumStartSeconds:60,finalizationReserveSeconds:15,reserveSeconds:225,costMicrousdPerSecond:2000,billingGranularitySeconds:1,maxConcurrent:1}));
 const ids:string[]=[];
 const read=async(id:string)=>(await db.select().from(sessions).where(eq(sessions.id,id)))[0];
 const begin=async(protect=true)=>{const s=await reserveControlledSession(owner.id,{bossId:boss.id,admissionKey:randomUUID()});ids.push(s.id);if(protect)await protectPendingAdmission(owner.id,s.id);return read(s.id);};
 const job=(s:Awaited<ReturnType<typeof read>>)=>{const live=(s.contextState as {live:{generation:string;deadline:number}}).live;return {sessionId:s.id,generation:live.generation,deadline:live.deadline};};
 const verifyReleased=async(id:string,reason:string)=>{const s=await read(id);expect(s).toMatchObject({terminationReason:reason,reservedSeconds:0,reservedCostMicrousd:0n,chargedCostMicrousd:0n,consumedSeconds:0});expect(s.reconciledAt).not.toBeNull();const [u]=await db.select().from(users).where(eq(users.id,owner.id));expect(u.reservedSeconds).toBe(0);expect((await db.select().from(usageLedger).where(and(eq(usageLedger.sessionId,id),eq(usageLedger.entryType,"release"))))).toHaveLength(1);};
 try{
  const first=await begin();const old=job(first),start=Date.now();expect(meetingTiming(first.contextState)).toBeNull();expect(first.providerConnectionId).toBeNull();expect(m.creates).toBe(0);expect(old.deadline*1000).toBe(pendingAdmissionAt(first.contextState)!.getTime());
  vi.setSystemTime(start+24000);
  const attempts=await Promise.allSettled([issueControlledConnection(owner.id,first.id),issueControlledConnection(owner.id,first.id)]);
  expect(attempts.filter(x=>x.status==="fulfilled")).toHaveLength(1);expect(m.creates).toBe(1);
  const bound=await read(first.id),newJob=job(bound),timing=meetingTiming(bound.contextState)!;
  expect(newJob.generation).not.toBe(old.generation);expect(Date.parse(timing.setupDeadlineAt)-start).toBe(64000);expect(Date.parse(timing.setupStartedAt!)-start).toBe(24000);expect(bound.expiresAt.getTime()-start).toBe(319000);
  expect(m.jobs.filter(j=>j.sessionId===first.id)).toHaveLength(3);
  vi.setSystemTime(start+44000); // original 40s admission deadline is already past
  await confirmControlledReady(owner.id,first.id,bound.providerConnectionId!,"completed");
  const active=await read(first.id),activeTiming=meetingTiming(active.contextState)!;expect(active.status).toBe("active");expect(activeTiming.activeStartAt).toBe(new Date(start+44000).toISOString());expect(active.contextState).toMatchObject({activeProtection:true});
  vi.setSystemTime(start+65000);await runStageWatchdog({...newJob,tickAt:Math.ceil(Date.parse(timing.setupDeadlineAt)/1000)});expect((await read(first.id)).status).toBe("active");
  await confirmControlledReady(owner.id,first.id,bound.providerConnectionId!,"completed");expect(meetingTiming((await read(first.id)).contextState)).toEqual(activeTiming);
  await expect(issueControlledConnection(owner.id,first.id)).rejects.toThrow();expect(m.creates).toBe(1);
  vi.setSystemTime(old.deadline*1000+1000);await endControlledSession(first.id,"absolute_deadline",undefined,old);expect((await read(first.id)).status).toBe("active");
  vi.setSystemTime(newJob.deadline*1000+1000);await endControlledSession(first.id,"absolute_deadline",undefined,newJob);const done=await read(first.id);expect(done.status).toBe("completed");expect(done.consumedSeconds).toBe(225);expect(done.terminationReason).toBe("absolute_deadline");
  const abandoned=await begin();const abandonedJob=job(abandoned);vi.setSystemTime(abandonedJob.deadline*1000+1);await expect(issueControlledConnection(owner.id,abandoned.id)).rejects.toThrow();await endControlledSession(abandoned.id,"absolute_deadline",undefined,abandonedJob);await endControlledSession(abandoned.id,"absolute_deadline",undefined,abandonedJob);await verifyReleased(abandoned.id,"pending_admission_expired");expect(m.creates).toBe(1);
  const crashed=await begin(false);vi.setSystemTime(crashed.expiresAt.getTime()+1);await cleanupExpiredUnboundAdmissions(owner.id);await verifyReleased(crashed.id,"pending_admission_expired");
  const failed=await begin();m.failTick=true;await expect(issueControlledConnection(owner.id,failed.id)).rejects.toThrow("Independent deadline unavailable");await verifyReleased(failed.id,"schedule_failed");expect(m.creates).toBe(1);
  const slow=await begin();m.slowAgent=true;await expect(issueControlledConnection(owner.id,slow.id)).rejects.toThrow();expect(m.creates).toBe(1);const slowState=await read(slow.id);vi.setSystemTime(Date.parse(meetingTiming(slowState.contextState)!.setupDeadlineAt)+1000);await runStageWatchdog({...job(slowState),tickAt:Math.ceil(Date.parse(meetingTiming(slowState.contextState)!.setupDeadlineAt)/1000)});await verifyReleased(slow.id,"setup_deadline");
  const timed=await begin();await issueControlledConnection(owner.id,timed.id);const timedBound=await read(timed.id),setupAt=Date.parse(meetingTiming(timedBound.contextState)!.setupDeadlineAt);vi.setSystemTime(setupAt+1000);await runStageWatchdog({...job(timedBound),tickAt:Math.ceil(setupAt/1000)});await verifyReleased(timed.id,"setup_deadline");expect(m.creates).toBe(2);
  // Simulate provider closing during Improvement before the existing final-assessment boundary.
  const interrupted=await begin();await issueControlledConnection(owner.id,interrupted.id);const connected=await read(interrupted.id);await confirmControlledReady(owner.id,interrupted.id,connected.providerConnectionId!,"completed");
  const [improving]=await db.update(sessions).set({currentStage:"improvement",processingState:"idle",stageDeadlineAt:new Date(Date.now()+10000),processingDeadlineAt:null}).where(eq(sessions.id,interrupted.id)).returning();
  const providerId=improving.providerConnectionId!,closedAt=Math.floor(Date.now()/1000)+2;
  m.provider.set(providerId,{...m.provider.get(providerId),status:"closed",closeReason:"connection_closed",closedAt,cost:0});vi.setSystemTime((closedAt+1)*1000);
  await expect(freezeRevision(owner.id,improving.id,improving.rowVersion,"closed-before-final")).rejects.toThrow("Provider closed");
  const ended=await read(improving.id);expect(ended).toMatchObject({status:"completed",terminationReason:"provider_closed",currentStage:"improvement",processingState:"finalizing",reservedSeconds:0});expect(ended.reconciledAt).not.toBeNull();expect(ended.providerClosedAt?.getTime()).toBe(closedAt*1000);
  // A scheduled callback must also settle a closed provider without beginning another assessment.
  const closedTick=await begin();await issueControlledConnection(owner.id,closedTick.id);const tickBound=await read(closedTick.id);await confirmControlledReady(owner.id,closedTick.id,tickBound.providerConnectionId!,"completed");
  const [tickImproving]=await db.update(sessions).set({currentStage:"improvement",processingState:"idle",stageDeadlineAt:new Date(Date.now()+10000),processingDeadlineAt:null}).where(eq(sessions.id,closedTick.id)).returning();const tick=stageBoundaryJob(tickImproving)!;
  m.provider.set(tickImproving.providerConnectionId!,{...m.provider.get(tickImproving.providerConnectionId!),status:"closed",closeReason:"connection_closed",closedAt:Math.floor(Date.now()/1000)+2,cost:0});vi.setSystemTime(tick.tickAt!*1000+1);await runStageWatchdog(tick);expect(await read(closedTick.id)).toMatchObject({status:"completed",terminationReason:"provider_closed",currentStage:"improvement",processingState:"finalizing",reservedSeconds:0});console.log("BALDBOSS_CLOSED_PROVIDER_STAGE_VERIFIED browser_and_watchdog");
  const input={bossId:boss.id,admissionKey:randomUUID()};
  await expect(admitSession(owner.id,input)).rejects.toThrow("provider safety gate");
  await db.update(bosses).set({status:"published",researchConfig:{enabled:false,syncStatus:"matched",verifiedMapping:true,providerVoiceId:"fixture-voice"}}).where(eq(bosses.id,boss.id));
  await db.update(appConfig).set({liveEnabled:true,publicBudgetMicrousd:g.publicChargedMicrousd+10_000_000n,usagePolicy:{...g.usagePolicy as object,schedulerAccounting:initial,controlledTestEnabled:false}}).where(eq(appConfig.id,"global"));
  vi.stubEnv("BALDBOSS_PUBLIC_RESERVATION_POLICY",JSON.stringify({minimumStartSeconds:60,finalizationReserveSeconds:15,reserveSeconds:225,costMicrousdPerSecond:2000,billingGranularitySeconds:1,maxConcurrent:1}));m.publicRelease=true;
  const pub=await admitSession(owner.id,input);ids.push(pub.id);expect(pub.budgetPool).toBe("public");expect(pub.bossId).toBe(boss.id);expect(pub.configSnapshot).toMatchObject({executionMode:"public",providerMode:"napster"});expect((await admitSession(owner.id,input)).id).toBe(pub.id);expect(m.creates).toBe(4);
  await protectPendingAdmission(owner.id,pub.id);await expect(issueControlledConnection(randomUUID(),pub.id)).rejects.toThrow();expect(m.creates).toBe(4);
  await issueControlledConnection(owner.id,pub.id);expect(m.agentIds.at(-1)).toBe(boss.napsterAgentId);expect(m.creates).toBe(5);const publicBound=await read(pub.id);
  await confirmControlledReady(owner.id,pub.id,publicBound.providerConnectionId!,"completed");expect((await read(pub.id)).status).toBe("active");
  vi.setSystemTime(Date.now()+10000);await endControlledSession(pub.id,"user_requested",owner.id);const settledPublic=await read(pub.id);expect(settledPublic.status).toBe("completed");expect(settledPublic.reservedCostMicrousd).toBe(0n);expect(settledPublic.chargedCostMicrousd).toBe(0n);const [afterPublic]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));expect(afterPublic.publicReservedMicrousd).toBe(g.publicReservedMicrousd);expect(afterPublic.reserveReservedMicrousd).toBe(g.reserveReservedMicrousd);console.log("BALDBOSS_PUBLIC_FIXTURE_VERIFIED exact-selected-agent; idempotent; cross-owner-denied; public-ledger; independently-scheduled; mocked-provider");
  console.log("BALDBOSS_PRECONNECT_DB_VERIFIED "+JSON.stringify({admissionWaitMs:24000,setupWindowMs:40000,readyOffsetMs:44000,duplicateConnects:1,oldExpiryNoop:true,abandonedReleased:true,scheduleFailureReleased:true,slowPreflightNoProvider:true,setupTimeoutNoUserCharge:true,outerStopUserSeconds:done.consumedSeconds}));
 }finally{
  for(const id of ids){try{const s=await read(id);if(!s.reconciledAt)await endControlledSession(id,"fixture_cleanup",owner.id);}catch{/* failure remains visible to isolated preflight */}}
  vi.useRealTimers();vi.unstubAllEnvs();
  await db.update(appConfig).set({usagePolicy:g.usagePolicy,liveEnabled:g.liveEnabled,publicBudgetMicrousd:g.publicBudgetMicrousd}).where(eq(appConfig.id,"global"));
  await db.update(bosses).set({status:"archived",archivedAt:new Date()}).where(eq(bosses.id,boss.id));
  await db.update(users).set({status:"deleted",deletedAt:new Date()}).where(eq(users.id,owner.id));
 }
},180000);
