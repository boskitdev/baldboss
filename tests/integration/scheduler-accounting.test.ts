import {expect,it,vi} from "vitest";
import {randomUUID} from "node:crypto";
import {eq} from "drizzle-orm";
vi.mock("server-only",()=>({}));
import {withDatabase} from "../../src/integrations/database/transaction.server";
import {appConfig} from "../../src/integrations/database/schema";
import {mutateScheduler} from "../../src/integrations/scheduler/accounting.server";
import {schedulerLedger,schedulerTotals,reserveScheduler,claimOperation,acknowledge,closeScheduler,reconcileOperation} from "../../src/integrations/scheduler/accounting";
const isolated=process.env.VERCEL_ENV==="preview"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.BALDBOSS_RUN_DB_TESTS==="1"&&!!process.env.DATABASE_URL;
it.skipIf(!isolated)("serializes scheduler reservations and duplicate operations on real isolated Neon; releases unused capacity",async()=>{
 const original=await withDatabase(async db=>(await db.select().from(appConfig).where(eq(appConfig.id,"global")))[0].usagePolicy);
 const set=async(usage:unknown)=>withDatabase(db=>db.transaction(async tx=>{await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");await tx.update(appConfig).set({usagePolicy:usage as Record<string,unknown>}).where(eq(appConfig.id,"global"));}));
 const initial=schedulerLedger({});initial.externalVerified=true;
 try{
  await set({...original as object,schedulerAccounting:initial});
  const ids=Array.from({length:3},()=>randomUUID());
  const results=await Promise.allSettled(ids.map(id=>mutateScheduler(l=>{reserveScheduler(l,id,138);return id;})));
  const admitted=results.flatMap(x=>x.status==="fulfilled"?[x.value]:[]);expect(admitted).toHaveLength(2);
  const get=async()=>withDatabase(async db=>schedulerLedger((await db.select().from(appConfig).where(eq(appConfig.id,"global")))[0].usagePolicy));
  expect(schedulerTotals(await get(),138)).toMatchObject({reserved:88,available:0});
  const job={sessionId:admitted[0],generation:randomUUID(),deadline:200};
  const claims=await Promise.all([mutateScheduler(l=>claimOperation(l,job)),mutateScheduler(l=>claimOperation(l,job))]);expect(claims.filter(x=>x.created)).toHaveLength(1);
  await mutateScheduler(l=>acknowledge(l,job,"msg_fixture"));
  await mutateScheduler(l=>closeScheduler(l,job.sessionId));
  expect(schedulerTotals(await get(),138)).toMatchObject({consumed:1,reserved:47});
  await mutateScheduler(l=>reconcileOperation(l,job,"msg_fixture","delivered",1));
  await mutateScheduler(l=>closeScheduler(l,admitted[1]));
  expect(schedulerTotals(await get(),138)).toMatchObject({consumed:1,reserved:0,available:87});
 }finally{await set(original);}
},90000);
