import {expect,it,vi} from "vitest";
import {randomUUID} from "node:crypto";
import {providerHardBoundVerified,supervisedAccess,supervisedReservation,supervisedSchema,SUPERVISED_RISK_REVISION,supervisedSnapshotAllowed,controlledReady,SMOKE_SECONDS} from "../../src/modules/sessions/controlled-policy";
import {STAGING_HOST,STAGING_ORIGIN,STAGING_BOSS,stagingDeployment,intendedStagingRequest} from "../../src/modules/sessions/execution-policy";
import {stageBoundaryJob} from "../../src/integrations/scheduler/qstash";
import {calculateReservation} from "../../src/modules/sessions/admission";
import {napsterCapabilities} from "../../src/integrations/napster/capabilities";
const bossId=randomUUID(),clerkId="test_owner",allowlist="test_owner,test_other";
const supervisedTest={mode:"smoke",clerkId,bossId,riskRevision:SUPERVISED_RISK_REVISION,smokeAccepted:false};
const usage={controlledTestEnabled:true,supervisedTest};
it("keeps public/hard-bound gates closed and requires explicit supervised mode, exact identity and Boss",()=>{
 expect(providerHardBoundVerified()).toBe(false);expect(napsterCapabilities.publicLiveReady).toBe(false);
 expect(supervisedAccess(usage,clerkId,bossId,allowlist)).toBe(true);
 expect(supervisedAccess(usage,"test_other",bossId,allowlist)).toBe(false);
 expect(supervisedAccess(usage,clerkId,randomUUID(),allowlist)).toBe(false);
 expect(supervisedAccess({...usage,controlledTestEnabled:false},clerkId,bossId,allowlist)).toBe(false);
 expect(supervisedAccess(usage,clerkId,bossId,"test_other")).toBe(false);
 expect(supervisedAccess({controlledTestEnabled:true},clerkId,bossId,allowlist)).toBe(false);
});
it("only allows the explicitly authorized staging deployment with audited handoff and origin",()=>{try{
 for(const key of ["NAPSTER_API","BALDBOSS_TOOL_CALLBACK_SECRET","QSTASH_TOKEN","QSTASH_CURRENT_SIGNING_KEY","QSTASH_NEXT_SIGNING_KEY","BALDBOSS_CALLBACK_AUTOMATION_SECRET"])vi.stubEnv(key,"fixture");
 const env={VERCEL_ENV:"preview",BALDBOSS_LIVE_STAGING:"1",BALDBOSS_PREVIEW_ISOLATED:"1",BALDBOSS_RUN_DB_TESTS:"0",VERCEL_GIT_COMMIT_REF:"live-hardening",VERCEL_GIT_REPO_OWNER:"boskitdev",VERCEL_GIT_REPO_SLUG:"baldboss",VERCEL_BRANCH_URL:STAGING_HOST,VERCEL_URL:"baldboss-fixture-boskit.vercel.app",BALDBOSS_DEADLINE_URL:STAGING_ORIGIN+"/api/internal/deadline",DATABASE_URL:"postgresql://ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech/db",BALDBOSS_TEST_CLERK_IDS:allowlist};
 for(const [k,v] of Object.entries(env))vi.stubEnv(k,v);
 const approved={...usage,supervisedTest:{...supervisedTest,bossId:STAGING_BOSS},stagingHandoff:{environment:"live-hardening",productionDisabled:true,productionBudgetLocked:true,previousChargedMicrousd:"0",previousReservedMicrousd:"0"},liveExecution:{deployment:env.VERCEL_URL,origin:STAGING_ORIGIN}};
 expect(stagingDeployment()).toBe(env.VERCEL_URL);expect(controlledReady()).toBe(false);expect(controlledReady(approved,clerkId,STAGING_BOSS)).toBe(true);
 expect(controlledReady({...approved,liveExecution:{deployment:"old",origin:STAGING_ORIGIN}},clerkId,STAGING_BOSS)).toBe(false);
 expect(controlledReady({...approved,stagingHandoff:null},clerkId,STAGING_BOSS)).toBe(false);
 expect(intendedStagingRequest(STAGING_HOST,STAGING_ORIGIN)).toBe(true);expect(intendedStagingRequest("other.example",STAGING_ORIGIN)).toBe(false);expect(intendedStagingRequest(STAGING_HOST,"https://other.example")).toBe(false);
 for(const [k,v] of Object.entries({VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"other",VERCEL_GIT_REPO_OWNER:"other",VERCEL_BRANCH_URL:"other.example",DATABASE_URL:"postgresql://other.example/db",BALDBOSS_LIVE_STAGING:"0",BALDBOSS_RUN_DB_TESTS:"1"})){vi.stubEnv(k,v);expect(controlledReady(approved,clerkId,STAGING_BOSS)).toBe(false);vi.stubEnv(k,env[k as keyof typeof env]);}
 }finally{vi.unstubAllEnvs();}});
it("binds the pinned risk revision and prevents evaluation until smoke acceptance",()=>{expect(supervisedSchema.safeParse({...supervisedTest,mode:"evaluation"}).success).toBe(false);expect(supervisedSchema.safeParse({...supervisedTest,mode:"evaluation",smokeAccepted:true}).success).toBe(true);expect(supervisedSnapshotAllowed({supervisedMode:"smoke",supervisedRiskRevision:SUPERVISED_RISK_REVISION},usage,clerkId,bossId,allowlist)).toBe(true);expect(supervisedSnapshotAllowed({supervisedMode:"evaluation",supervisedRiskRevision:SUPERVISED_RISK_REVISION},usage,clerkId,bossId,allowlist)).toBe(false);});
it("reserves 60-second smoke with one connection and a longer evaluation envelope",()=>{const p=supervisedReservation("smoke");expect(p.reserveSeconds).toBe(SMOKE_SECONDS);expect(p.maxConcurrent).toBe(1);expect(supervisedReservation("evaluation").reserveSeconds).toBeGreaterThan(SMOKE_SECONDS);expect(calculateReservation({available:600,budget:30000000n,unfinished:0,policy:p})).toEqual({seconds:60,cost:120000n});expect(()=>calculateReservation({available:600,budget:30000000n,unfinished:1,policy:p})).toThrow();expect(()=>calculateReservation({available:600,budget:119999n,unfinished:0,policy:p})).toThrow();});
it("schedules the 45s smoke stop even when browser is not connected",()=>{const id=randomUUID(),generation=randomUUID(),deadline=1000;const row={id,status:"pending",budgetPool:"reserve",currentStage:"pitch",processingState:"idle",stageDeadlineAt:null,processingDeadlineAt:null,expiresAt:new Date(deadline*1000),contextState:{live:{generation,deadline}},configSnapshot:{providerMode:"napster",supervisedMode:"smoke"}};expect(stageBoundaryJob(row)).toEqual({sessionId:id,generation,deadline,tickAt:985});expect(stageBoundaryJob({...row,status:"active"})).toEqual({sessionId:id,generation,deadline,tickAt:985});expect(stageBoundaryJob({...row,status:"completed"})).toBeNull();});
