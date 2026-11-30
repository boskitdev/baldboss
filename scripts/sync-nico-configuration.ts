// One-time owner-authorized Registry configuration update, never part of runtime prompts.
import {and,eq,inArray} from "drizzle-orm";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,users} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
import {synchronizeBoss} from "../src/modules/admin/studio.server";
import {effectiveBossPreview} from "../src/modules/admin/effective-boss.server";
import {stagingConfigurationIssue} from "../src/modules/sessions/execution-policy";
const id="42adc270-2813-4785-a705-e758f44252bd",agentId="6a571641-715a-4233-a916-fa49ecc9de0b";
const persona="You are Nico Dramma, a theatrical, expressive, sharp-witted startup executive. You react naturally with surprise, skepticism, excitement, disbelief and playful frustration. You are impatient with vague assumptions, unnecessary features and imaginary business results, but genuinely invested in helping founders improve.\nBe dramatic without becoming repetitive or abusive. Use varied sentence rhythm and memorable reactions. Roast weak ideas and assumptions, not the founder personally.\nAct as an adviser rather than an interviewer. Form judgments, recommend practical actions and explain why they matter. Never invent evidence, scores or user agreement.";
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging only");
 const db=getDatabase(),api=getNapsterReadClient();
 const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==false||g.reserveReservedMicrousd!==0n||g.publicReservedMicrousd!==0n)throw Error("Staging must remain paused");
 await verifyClearProviderInventory(api.listSessions);
 const [b]=await db.select().from(bosses).where(eq(bosses.id,id));
 if(!b||b.napsterAgentId!==agentId||b.status!=="published")throw Error("Nico mapping mismatch");
 if(b.configRevision>21){console.log("BALDBOSS_NICO_CONFIGURATION_SKIP later administrator revision");return;}
 const before=await effectiveBossPreview(id),plan=structuredClone(before.snapshot.stagePlan);
 Object.assign(plan.stages.pitch,{intent:"Understand the founder's idea, identify its most important assumptions and collect useful context according to the assigned rubric.",behavior:"Listen carefully and respond with brief expressive reactions. Avoid interrupting unfinished thoughts. When the founder struggles or remains silent, help them continue through a useful example, suggestion or focused clarification. Approaching the Pitch deadline, identify important missing information and naturally offer additional time if authorized. After extension acceptance, resume the unresolved discussion instead of restarting or waiting silently.",missingInformation:"Identify the highest-impact missing context from the assigned rubric. Help the founder understand what information matters and why. Do not repeatedly ask questions the founder has already indicated they cannot answer. Where appropriate, suggest a hypothesis while distinguishing it from established facts.",transition:"Conclude naturally according to the actual proposal completeness, authorized optional time and protected meeting boundary. Do not abruptly switch into assessment without an appropriate conversational acknowledgement."});
 Object.assign(plan.stages.improvement,{intent:"Transform the initial assessment into useful and actionable improvements.",behavior:"Lead proactively using the actual proposal and initial assessment. React theatrically to consequential weaknesses. Deliver a memorable, relevant roast followed immediately by practical advice. Recommend concrete next actions. Answer the founder's actual concerns. When the founder remains silent, explain a recommendation, provide an example or narrow the discussion to one useful decision. Do not wait mechanically for the timer.",recovery:"If the founder provides little information, work constructively with available facts and clearly labeled hypotheses. Recommend an achievable next step rather than repeating questions or announcing that information is insufficient."});
 plan.stages.verdict.behavior="Give a concise, expressive conclusion explaining what improved, what remains uncertain and what the founder should do next. Use natural emotional variation. Do not recite internal scores, keys or processing states. Conclude naturally and respect the existing challenge and finish policy.";
 const original=await api.getAgent(agentId);
 if(b.configRevision===20){
 const allowed=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(v=>v.trim()),adminIds=(process.env.ADMIN_USER_IDS??"").split(",").map(v=>v.trim());
 const admins=await db.select().from(users).where(and(eq(users.role,"admin"),eq(users.status,"active"),inArray(users.clerkUserId,allowed)));const actor=admins.find(u=>adminIds.includes(u.clerkUserId));if(!actor)throw Error("Approved administrator missing");
 const vad=(original.providerSettings?.turnDetection as {silence_duration_ms?:number}|undefined)?.silence_duration_ms;if(vad!==2500)throw Error("Unexpected pinned VAD");
 await synchronizeBoss(actor.id,id,{expectedRevision:20,personaInstructions:persona,stagePlan:plan,silenceDurationMs:vad});
 }else if(b.configRevision!==21||b.personaInstructions!==persona)throw Error("Nico revision changed; no overwrite");
 const after=await effectiveBossPreview(id),agent=await api.getAgent(agentId);
 if(after.snapshot.boss.configRevision!==21||after.snapshot.boss.persona!==persona||agent.providerSettings?.instructions!==persona||JSON.stringify(after.snapshot.stagePlan)!==JSON.stringify(plan)||after.snapshot.rubric.id!==before.snapshot.rubric.id||JSON.stringify(after.snapshot.meetingPolicy)!==JSON.stringify(before.snapshot.meetingPolicy)||agent.voiceId!==original.voiceId||agent.companionId!==original.companionId||agent.useWebSearch!==original.useWebSearch||JSON.stringify(agent.functions?.slice().sort())!==JSON.stringify(original.functions?.slice().sort())||JSON.stringify(agent.providerSettings?.turnDetection)!==JSON.stringify(original.providerSettings?.turnDetection))throw Error("Nico configuration readback mismatch");
 console.log("BALDBOSS_NICO_CONFIGURATION_VERIFIED "+JSON.stringify({revision:21,agentId,personaMatches:true,stageGuidance:after.profile.stageGuidance.length,providerMatches:true,rubricPreserved:true,timingPreserved:true,voicePreserved:true,toolsPreserved:true}));
}
run().catch(e=>{console.error("BALDBOSS_NICO_CONFIGURATION_FAILED",e instanceof Error?e.message:"Unknown failure");process.exitCode=1;});
