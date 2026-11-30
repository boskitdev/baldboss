import {eq,sql} from "drizzle-orm";
import {withDatabase} from "../src/integrations/database/transaction.server";
import {appConfig,sessions,auditLogs} from "../src/integrations/database/schema";
import {stagingConfigurationIssue} from "../src/modules/sessions/execution-policy";
import {schedulerLedger,schedulerTotals} from "../src/integrations/scheduler/accounting";
import {reconcileSchedulerOperations,schedulerCeiling} from "../src/integrations/scheduler/accounting.server";
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging only");
 const read=async()=>withDatabase(async db=>{const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));if(!g||!g.liveEnabled||g.publicReservedMicrousd!==0n||g.reserveReservedMicrousd!==0n||(await db.select({id:sessions.id}).from(sessions).where(sql`${sessions.reconciledAt} is null`).limit(1)).length)throw Error("Quiescent staging required");return schedulerTotals(schedulerLedger(g.usagePolicy),schedulerCeiling());});
 const before=await read();console.log("BALDBOSS_SCHEDULER_RECOVERY_BEFORE "+JSON.stringify(before));
 if(before.available>=88)return;
 let checked=0,resolved=0;
 for(let i=0;i<4;i++){const current=await read();if(current.active===0||current.available>=88&&i>=1)break;const result=await reconcileSchedulerOperations({closedOnly:true,limit:6});checked+=result.checked;resolved+=result.resolved;if(!result.checked)break;}
 const after=await read();await withDatabase(db=>db.insert(auditLogs).values({actorType:"system",action:"reconcile-staging-scheduler-capacity",resourceType:"settings",resourceId:"global",outcome:after.available>=88?"success":"unresolved",redactedChanges:{before,after,checked,resolved,ownerRequested:true,reset:false}}));
 console.log("BALDBOSS_SCHEDULER_RECOVERY_AFTER "+JSON.stringify({before:before.available,after:after.available,checked,resolved,consumed:after.consumed,reserved:after.reserved,ceiling:after.ceiling,reset:false,admissionReady:after.available>=88}));
}
run().catch(e=>{console.error("BALDBOSS_SCHEDULER_RECOVERY_FAILED",e instanceof Error?e.message:"unknown");process.exitCode=1;});
