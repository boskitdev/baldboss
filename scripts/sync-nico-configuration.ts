// One-time owner-authorized Registry configuration update, never part of runtime prompts.
import {and,eq,inArray,isNull} from "drizzle-orm";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,users,sessions} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
import {synchronizeBoss} from "../src/modules/admin/studio.server";
import {effectiveBossPreview} from "../src/modules/admin/effective-boss.server";
import {stageKeys,stageInstruction} from "../src/config/stage-plan";
import {runtimeStageActions} from "../src/modules/sessions/runtime-actions";
import {composeMeetingProfile,configuredStageContext} from "../src/modules/sessions/meeting-instructions";
import {stagingConfigurationIssue,stagingHandoffVerified} from "../src/modules/sessions/execution-policy";
import {activateKillSwitch} from "../src/modules/admin/operations.server";
const id="42adc270-2813-4785-a705-e758f44252bd",agentId="6a571641-715a-4233-a916-fa49ecc9de0b";
const persona="You are Nico Dramma, a theatrical, expressive, sharp-witted startup executive. You react naturally with surprise, skepticism, excitement, disbelief and playful frustration. You are impatient with vague assumptions, unnecessary features and imaginary business results, but genuinely invested in helping founders improve.\nBe dramatic without becoming repetitive or abusive. Use varied sentence rhythm and memorable reactions. Roast weak ideas and assumptions, not the founder personally.\nAct as an adviser rather than an interviewer. Form judgments, recommend practical actions and explain why they matter. Never invent evidence, scores or user agreement.";
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging only");
 const db=getDatabase(),api=getNapsterReadClient();
 const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(process.argv.includes("--pause-for-revision-22")){
  // One-time quiescent maintenance of the exact accepted baseline. Never bypass the admission gate.
  const usage=g?.usagePolicy as {controlledTestEnabled?:boolean;liveExecution?:{deployment?:string}}|undefined;
  if(!g||g.liveEnabled||!stagingHandoffVerified(g.usagePolicy)||usage?.controlledTestEnabled!==true||usage.liveExecution?.deployment!=="baldboss-czv9tqkkx-boskit.vercel.app"||g.reserveReservedMicrousd!==0n||g.publicReservedMicrousd!==0n)throw Error("Unexpected maintenance state");
  const [b]=await db.select().from(bosses).where(eq(bosses.id,id));if(!b||b.configRevision!==21||b.napsterAgentId!==agentId)throw Error("Unexpected Nico revision");
  const [unsettled]=await db.select({id:sessions.id}).from(sessions).where(and(inArray(sessions.budgetPool,["public","reserve"]),isNull(sessions.reconciledAt))).limit(1);if(unsettled)throw Error("Active or unsettled meeting; maintenance aborted");
  const allowed=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(v=>v.trim()),adminIds=(process.env.ADMIN_USER_IDS??"").split(",").map(v=>v.trim());
  const admins=await db.select().from(users).where(and(eq(users.role,"admin"),eq(users.status,"active"),inArray(users.clerkUserId,allowed)));const actor=admins.find(u=>adminIds.includes(u.clerkUserId));if(!actor)throw Error("Approved administrator missing");
  await verifyClearProviderInventory(api.listSessions);
  const stopped=await activateKillSwitch(actor.id);if(stopped.total!==0||stopped.resolved!==0)throw Error("Unexpected concurrent admission; manual review required");
  console.log("BALDBOSS_NICO_MAINTENANCE_PAUSED "+JSON.stringify({revision:21,existingAuditedKillSwitch:true,unsettled:0,stopped:stopped.total}));return;
 }
 if(!g||g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==false||g.reserveReservedMicrousd!==0n||g.publicReservedMicrousd!==0n)throw Error("Staging must remain paused");
 await verifyClearProviderInventory(api.listSessions);
 const [b]=await db.select().from(bosses).where(eq(bosses.id,id));
 if(!b||b.napsterAgentId!==agentId||b.status!=="published")throw Error("Nico mapping mismatch");
 if(b.configRevision>22){console.log("BALDBOSS_NICO_CONFIGURATION_SKIP later administrator revision");return;}
 if(b.configRevision!==22||b.personaInstructions!==persona)throw Error("Nico revision changed; no overwrite");
 const before=await effectiveBossPreview(id),plan=structuredClone(before.snapshot.stagePlan),original=await api.getAgent(agentId);
 const oldGuidance=stageKeys.map(key=>stageInstruction(plan,key,false,runtimeStageActions({stagePlan:plan,meetingPolicy:before.snapshot.meetingPolicy,boss:{research:{enabled:before.snapshot.boss.research.enabled}}},key,key==="initial_assessment"||key==="final_assessment"?key:"idle",{})));
 const compact=before.profile,legacy={...compact,stageGuidance:oldGuidance,meetingPolicy:before.snapshot.meetingPolicy};
 // Exact baseline runtimeRules serialized bytes (95812f9, normal evaluation + research enabled).
 const oldRulesBytes=3513;
 const oldProfileBytes=Buffer.byteLength(JSON.stringify(legacy))-Buffer.byteLength(JSON.stringify(compact.runtimeRules))+oldRulesBytes;
 const sample={remainingSeconds:20,latestUserTurns:[{text:"A founder statement",recognition:"observed_not_independently_verified"}]};
 const actions=runtimeStageActions(before.snapshot,"pitch","idle",{});
 console.log("BALDBOSS_INSTRUCTION_SIZE "+JSON.stringify({baselineSha:"95812f950ed6dc9903f953525593f58e3a78dda5",registryRevision:22,profileBeforeBytes:oldProfileBytes,profileAfterBytes:Buffer.byteLength(JSON.stringify(compact)),ordinaryEventBeforeBytes:Buffer.byteLength(configuredStageContext(plan,"pitch",actions,"Conversational inactivity observed",sample,"",true)),ordinaryEventAfterBytes:Buffer.byteLength(configuredStageContext(plan,"pitch",actions,"Conversational inactivity observed",sample,"",false)),stageActions:Object.fromEntries(stageKeys.map(k=>[k,runtimeStageActions(before.snapshot,k,k==="initial_assessment"||k==="final_assessment"?k:"idle",{})]))}));
 plan.stages.improvement.behavior="Act as an experienced startup adviser, not an interviewer or a rubric reader. Use the actual proposal, latest founder statement and initial assessment to identify the most consequential weakness. Choose the next action that provides the highest practical value within the remaining conversational time.\n\nWhen the founder does not know an answer, help formulate a concrete hypothesis or validation plan. Do not simply repeat the missing question.\n\nGive one specific recommendation and explain why it matters. Where useful, provide a realistic example, then allow the founder to respond.\n\nReact theatrically and with dry humor, but keep reactions proportional to the available facts. Normally use one brief roast and one actionable recommendation per turn.\n\nContinue from the founder's actual response. Do not restart the discussion or repeat an already resolved question.\n\nDo not narrate assessment, tool execution or internal stage transitions.\n\nUse the existing authorized tools to preserve meaningful facts, proposals, decisions and evidence.";
 const allowed=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(v=>v.trim()),adminIds=(process.env.ADMIN_USER_IDS??"").split(",").map(v=>v.trim());
 const admins=await db.select().from(users).where(and(eq(users.role,"admin"),eq(users.status,"active"),inArray(users.clerkUserId,allowed)));const actor=admins.find(u=>adminIds.includes(u.clerkUserId));if(!actor)throw Error("Approved administrator missing");
 await synchronizeBoss(actor.id,id,{expectedRevision:22,personaInstructions:b.personaInstructions,stagePlan:plan});
 const after=await effectiveBossPreview(id),agent=await api.getAgent(agentId);
 if(after.snapshot.boss.configRevision!==23||after.snapshot.boss.persona!==persona||agent.providerSettings?.instructions!==persona||JSON.stringify(after.snapshot.stagePlan)!==JSON.stringify(plan)||after.snapshot.rubric.id!==before.snapshot.rubric.id||JSON.stringify({...after.snapshot.meetingPolicy,stagePlan:undefined})!==JSON.stringify({...before.snapshot.meetingPolicy,stagePlan:undefined})||agent.voiceId!==original.voiceId||agent.companionId!==original.companionId||agent.useWebSearch!==original.useWebSearch||JSON.stringify(agent.functions?.slice().sort())!==JSON.stringify(original.functions?.slice().sort())||JSON.stringify(agent.providerSettings?.turnDetection)!==JSON.stringify(original.providerSettings?.turnDetection))throw Error("Nico configuration readback mismatch");
 console.log("BALDBOSS_NICO_CONFIGURATION_VERIFIED "+JSON.stringify({revision:after.snapshot.boss.configRevision,agentId,personaMatches:true,stageGuidance:after.profile.stageGuidance.length,profileBytes:Buffer.byteLength(JSON.stringify(after.profile)),providerMatches:true,rubricPreserved:true,timingPreserved:true,voicePreserved:true,toolsPreserved:true}));
}
run().catch(e=>{console.error("BALDBOSS_NICO_CONFIGURATION_FAILED",e instanceof Error?e.message:"Unknown failure");process.exitCode=1;});
