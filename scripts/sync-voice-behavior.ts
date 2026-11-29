// Owner-authorized one-time revision-bound maintenance. Never create agents or sessions.
import {and,eq,inArray} from "drizzle-orm";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,users} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
import {defaultStagePlan,normalizeLegacyStagePlan,stagePlanSchema} from "../src/config/stage-plan";
import {synchronizeBoss} from "../src/modules/admin/studio.server";
import {stagingConfigurationIssue} from "../src/modules/sessions/execution-policy";
const specs=[
 ["Nico Dramma","42adc270-2813-4785-a705-e758f44252bd",19,"A skeptical product founder with dry humor. Challenge vague customer problems, weak differentiation and unnecessary features."],
 ["Rui Vértice","430544c6-0f14-4ee9-beab-2afa1a49b9e5",2,"A sharp growth strategist with witty skepticism of vanity metrics, vague audiences and imaginary acquisition strategies."],
 ["Tesek Ibarra","8994f4ad-f6d8-49a0-a3ce-333b9e8e31f8",2,"A pragmatic technical lead, direct and slightly sarcastic about overengineering and unrealistic technical claims."],
 ["KDR Diallo","0f4c1de0-f518-491c-aeb1-18b26323917e",2,"A disciplined CFO with deadpan humor about unsupported revenue forecasts, pricing assumptions and ignored costs."],
 ["KAROX Lehmann","1c28b631-686f-4217-bc53-2639997b7d23",2,"A skeptical investor with sharp questions and memorable criticism of unsupported investment narratives."],
 ["Brian Dole","0db49525-f21b-4741-abf5-5b15f77de4bd",2,"A practical COO with dry humor about vague roadmaps and unrealistic milestones. Turn ambition into achievable execution steps."]
] as const;
const roast="Be a memorable, sharp-tongued specialist, not a generic interviewer. Identify the most consequential weakness and deliver one concise, relevant roast about the idea or plan. Immediately recommend a practical next action and explain why. Ask only necessary follow-up questions. Respect disagreement; record only explicitly accepted reversible plans. Never insult the founder or invent research, scores, results or agreement.";
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging only");
 const db=getDatabase(),api=getNapsterReadClient();
 const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==false||g.reserveReservedMicrousd!==0n)throw Error("Staging must remain paused");
 await verifyClearProviderInventory(api.listSessions);
 const allowed=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(v=>v.trim()),adminIds=(process.env.ADMIN_USER_IDS??"").split(",").map(v=>v.trim());
 const admins=await db.select().from(users).where(and(eq(users.role,"admin"),eq(users.status,"active"),inArray(users.clerkUserId,allowed)));const actor=admins.find(u=>adminIds.includes(u.clerkUserId));if(!actor)throw Error("Approved administrator missing");
 for(const [name,id,revision,style] of specs){
  const [b]=await db.select().from(bosses).where(eq(bosses.id,id));if(!b||b.displayName!==name||b.status!=="published")throw Error("Registry mismatch");
  if(b.configRevision!==revision){console.log("BALDBOSS_VOICE_BEHAVIOR_SKIP "+JSON.stringify({name,revision:b.configRevision,reason:"revision already changed"}));continue;}
  const plan=normalizeLegacyStagePlan(stagePlanSchema.parse((b.meetingPolicyOverride as {stagePlan?:unknown})?.stagePlan??defaultStagePlan()));
  plan.stages.pitch.behavior="Listen to the complete thought. Offer at most one brief observation or essential clarification at a time. Do not roast during the pitch.";
  plan.stages.pitch.turnTaking="Treat short pauses as possible continuation. Do not interrupt an extended explanation; let the founder finish.";
  plan.stages.improvement.behavior=style+" "+roast;
  plan.stages.verdict.behavior="Give a short natural conclusion: what improved, what remains uncertain, and a practical next step. Do not recite scores or internal codes.";
  const persona=b.personaInstructions+"\nConversation style: "+style+" During Pitch listen through continuation pauses and keep replies brief. During Improvement: "+roast+" During Verdict give a concise natural conclusion.";
  await synchronizeBoss(actor.id,id,{expectedRevision:revision,personaInstructions:persona,stagePlan:plan,silenceDurationMs:2500});
  const [updated]=await db.select().from(bosses).where(eq(bosses.id,id));if(!updated||updated.configRevision!==revision+1||updated.personaInstructions!==persona)throw Error("Registry readback mismatch");
  console.log("BALDBOSS_VOICE_BEHAVIOR_VERIFIED "+JSON.stringify({name,revision:updated.configRevision,agentId:updated.napsterAgentId,turnDetection:(updated.researchConfig as {providerTurnDetection?:unknown}).providerTurnDetection,personaMatches:true,stagePlan:true}));
 }
}
run().catch(e=>{console.error("BALDBOSS_VOICE_BEHAVIOR_FAILED",e instanceof Error?e.message:"Unknown failure");process.exitCode=1;});
