import {eq,and} from "drizzle-orm";
import {getDatabase} from "../src/integrations/database/client.server";
import {sessions,sessionEvents,sessionMessages,appConfig,users} from "../src/integrations/database/schema";
import {recoverClosedHistory} from "../src/modules/sessions/connection.server";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {stagingConfigurationIssue} from "../src/modules/sessions/execution-policy";
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Recovery restricted to exact staging environment");
 const db=getDatabase(),id="b6d8bbea-e860-4a80-91f6-82102efe2f8d",connection="971bb906-5b5d-4330-94df-196a9a448d5a";
 const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 const [s]=await db.select().from(sessions).where(eq(sessions.id,id));
 const [u]=await db.select().from(users).where(eq(users.id,s.userId));
 const approved=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(x=>x.trim());
 if(!g||g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==false||g.reserveReservedMicrousd!==0n||!u||!approved.includes(u.clerkUserId)||s.status!=="completed"||s.providerConnectionId!==connection||s.consumedSeconds!==29||s.chargedCostMicrousd!==58300n||!s.reconciledAt||!s.providerClosedAt)throw Error("Historical recovery binding unavailable");
 const api=getNapsterReadClient(),history=await api.getSessionHistory(connection);
 if(history.invalidMessages||history.unsupported||history.items.length!==3||history.items.filter(x=>x.role==="user").length!==2)throw Error("Historical provider evidence changed");
 const first=await recoverClosedHistory(s.userId,id),second=await recoverClosedHistory(s.userId,id);
 const [after]=await db.select().from(sessions).where(eq(sessions.id,id)),[budget]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 const msgs=await db.select().from(sessionMessages).where(eq(sessionMessages.sessionId,id));
 const events=await db.select().from(sessionEvents).where(and(eq(sessionEvents.sessionId,id),eq(sessionEvents.eventType,"provider_history_unattributed")));
 const persisted=[...msgs.map(m=>({speaker:m.speaker,text:m.content,time:m.startedAt?.getTime()})),...events.map(e=>({speaker:(e.payload as {speaker:string}).speaker,text:(e.payload as {text:string}).text,time:e.occurredAt.getTime()}))].sort((a,b)=>(a.time??0)-(b.time??0));
 if(!second.alreadyImported||second.imported!==0||persisted.length!==3||persisted.some((m,i)=>m.text!==history.items[i].text||m.speaker!==(history.items[i].role==="user"?"user":"boss")||m.time!==new Date(history.items[i].timestamp*1000).getTime())||after.chargedCostMicrousd!==s.chargedCostMicrousd||after.consumedSeconds!==s.consumedSeconds||after.reconciledAt?.getTime()!==s.reconciledAt.getTime()||budget.reserveChargedMicrousd!==g.reserveChargedMicrousd||budget.reserveReservedMicrousd!==g.reserveReservedMicrousd)throw Error("History recovery readback mismatch");
 console.log("BALDBOSS_HISTORICAL_IMPORT "+JSON.stringify({status:first.status,imported:first.imported,repeatImported:second.imported,idempotent:second.alreadyImported,attributed:msgs.length,unattributed:events.length,textExact:true,chronologyExact:true,userMessages:2,agentMessages:1,toolEvents:history.toolEvents,sourceSpeechProven:false,chargeUnchanged:true,secondsUnchanged:true}));
}
run().catch(()=>{console.error("BALDBOSS_HISTORICAL_IMPORT_FAILED");process.exitCode=1;});
