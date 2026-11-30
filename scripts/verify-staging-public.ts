// Read-only activation evidence. Never opens a connection, changes routing or writes admission state.
import {eq,isNull} from "drizzle-orm";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,sessions,users} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
import {effectiveBossPreview} from "../src/modules/admin/effective-boss.server";
import {publicReservation} from "../src/modules/sessions/public-execution";
import {assertDurationCompatible} from "../src/modules/sessions/duration-policy";
import {stagingConfigurationIssue,stagingHandoffVerified} from "../src/modules/sessions/execution-policy";
import {schedulerLedger,schedulerTotals,schedulerActivationAvailable} from "../src/integrations/scheduler/accounting";
import {schedulerCeiling} from "../src/integrations/scheduler/accounting.server";
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging only");
 const db=getDatabase(),[g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||g.liveEnabled||!stagingHandoffVerified(g.usagePolicy)||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==false||g.publicBudgetMicrousd>120000000n||g.publicBudgetMicrousd<=g.publicChargedMicrousd||g.publicReservedMicrousd!==0n||g.reserveReservedMicrousd!==0n)throw Error("Unexpected budget or admission state");
 if((await db.select({id:sessions.id}).from(sessions).where(isNull(sessions.reconciledAt)).limit(1)).length)throw Error("Unsettled session");
 const scheduler=schedulerLedger(g.usagePolicy),totals=schedulerTotals(scheduler,schedulerCeiling());if(!schedulerActivationAvailable(scheduler,schedulerCeiling(),Math.floor(Date.now()/1000),88))throw Error("Scheduler capacity unavailable");
 const api=getNapsterReadClient();await verifyClearProviderInventory(api.listSessions);
 const published=await db.select().from(bosses).where(eq(bosses.status,"published"));if(!published.length)throw Error("No published Bosses");
 const result=[];for(const b of published){if(!b.avatarRef||!b.rubricVersionId||(b.researchConfig as {verifiedMapping?:boolean;syncStatus?:string}).verifiedMapping!==true||(b.researchConfig as {syncStatus?:string}).syncStatus!=="matched")throw Error("Unverified published Boss");
 const p=await effectiveBossPreview(b.id),reserve=publicReservation(p.snapshot.meetingPolicy);assertDurationCompatible(p.snapshot.meetingPolicy,reserve);result.push({name:b.displayName,revision:b.configRevision,requiredSeconds:reserve.reserveSeconds,estimatedOuterMicrousd:(reserve.reserveSeconds+70)*reserve.costMicrousdPerSecond});}
 const admins=await db.select({role:users.role,granted:users.grantedSeconds,charged:users.chargedSeconds,reserved:users.reservedSeconds}).from(users).where(eq(users.status,"active"));
 console.log("BALDBOSS_PUBLIC_ACTIVATION_PREFLIGHT "+JSON.stringify({revision:g.revision,published:result,publicBudget:g.publicBudgetMicrousd.toString(),publicCharged:g.publicChargedMicrousd.toString(),schedulerAvailable:totals.available,providerInventoryClear:true,unresolvedSessions:0,adminAllowance:admins.filter(x=>x.role==="admin").map(x=>x.granted-x.charged-x.reserved),providerHardBoundVerified:false,noConnectionsCreated:true}));
}
run().catch(e=>{console.error("BALDBOSS_PUBLIC_ACTIVATION_PREFLIGHT_FAILED",e instanceof Error?e.message:"Unknown");process.exitCode=1;});
