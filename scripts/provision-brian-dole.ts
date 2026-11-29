// Explicit staging-only launch bootstrap. Existing configured records are never overwritten.
import {and,eq,inArray,desc} from "drizzle-orm";
import {mkdir,writeFile} from "node:fs/promises";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,users,criteria,criterionVersions,rubrics,rubricVersions} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
import {saveBoss,changeBossStatus,saveCriterion,publishCriterion,saveRubric,publishRubric} from "../src/modules/admin/studio.server";
import {defaultStagePlan} from "../src/config/stage-plan";
import {defaultEndingPolicy} from "../src/config/ending-policy";
import {stagingConfigurationIssue,STAGING_BOSS,STAGING_AGENT,stagingHandoffVerified} from "../src/modules/sessions/execution-policy";
import {z} from "zod";
const specs=[{name:"Brian Dole",slug:"brian-dole",niche:"Operations & Execution",description:"A practical operations adviser who turns ambitious ideas into realistic execution plans.",persona:"A pragmatic COO. Recommend the order of execution, identify resource bottlenecks, challenge unrealistic schedules and propose measurable milestones. Do not merely ask the founder to make a plan. Distinguish proposed plans from completed execution.",criteria:[
["Execution Roadmap","Assess sequencing, dependencies and a realistic execution path.","What is the objective and what dependencies constrain the first milestone?","Check credible implementation timelines and dependencies; separate assumptions from observations."],
["Resource Allocation","Assess people, time, budget and resource bottlenecks.","What people, time and budget are available?","Check relevant resource costs and availability; label estimates."],
["Operational Feasibility","Assess process capacity, execution constraints and operational tradeoffs.","What must be operational and what constraints apply?","Verify material operational dependencies using credible sources."],
["Risk & Milestones","Assess risks, mitigations, measurable milestones and decision checkpoints.","What milestones and risks can be measured and mitigated?","Check relevant risk evidence and practical milestone definitions."]
]}];
const weights=[3000,2500,2500,2000];
const uuid=z.uuid();const exact=(s:string)=>s.normalize("NFC").trim();
const sameIds=(a:string[]|undefined,b:string[])=>!!a&&a.length===b.length&&[...a].sort().join()===b.slice().sort().join();
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging only");
 const db=getDatabase(),api=getNapsterReadClient();const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==false||g.reserveReservedMicrousd!==0n||!stagingHandoffVerified(g.usagePolicy))throw Error("Staging not locked and settled");
 const allowed=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(v=>v.trim()),adminIds=(process.env.ADMIN_USER_IDS??"").split(",").map(v=>v.trim());
 const admins=await db.select().from(users).where(and(eq(users.role,"admin"),eq(users.status,"active"),inArray(users.clerkUserId,allowed)));const actor=admins.find(u=>adminIds.includes(u.clerkUserId));if(!actor)throw Error("Approved administrator missing");
 await verifyClearProviderInventory(api.listSessions);
 let [nico]=await db.select().from(bosses).where(eq(bosses.id,STAGING_BOSS));if(!nico||nico.napsterAgentId!==STAGING_AGENT||!nico.rubricVersionId)throw Error("Existing Boss mapping absent");
 const template=await api.getAgent(STAGING_AGENT);const attachments=template.functions??[];if(attachments.length!==11||new Set(attachments).size!==11||!template.voiceId)throw Error("Tool or voice template unavailable");
 const [baseRubric]=await db.select().from(rubricVersions).where(eq(rubricVersions.id,nico.rubricVersionId));if(!baseRubric)throw Error("Published reference rubric unavailable");
 const req=async(path:string,body?:unknown)=>{const res=await fetch("https://napster-api.napster.com"+path,{method:body?"POST":"GET",headers:{"X-Api-Key":process.env.NAPSTER_API!,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error("Provider "+(body?"create":"read")+" HTTP "+res.status);return res.json();};
 const inventory=await req("/public/agents?pageSize=100&pageIndex=0");const agents=z.array(z.object({id:uuid,name:z.string(),companionId:uuid}).passthrough()).parse(Array.isArray(inventory)?inventory:inventory.items);if(!Array.isArray(inventory)&&(inventory.totalCount??agents.length)!==agents.length)throw Error("Incomplete agent inventory");
 const companion=z.object({id:uuid,firstName:z.string(),lastName:z.string(),previewUrl:z.string().nullable().optional(),status:z.string().optional()}).passthrough();
 const resolved=[];for(const spec of specs){
  const stock=await req("/public/companions/napster-stock?pageSize=100&pageIndex=0&search="+encodeURIComponent(spec.name.split(" ").at(-1)!));
  const matches=z.array(companion).parse(stock.items).filter(x=>exact(x.firstName+" "+x.lastName)===exact(spec.name));
  console.log("BALDBOSS_LINEUP_LOOKUP "+JSON.stringify({name:spec.name,count:matches.length,candidates:matches.map(x=>({id:x.id,status:x.status,preview:!!x.previewUrl}))}));
  if(matches.length!==1)throw Error("Exact stock match unavailable: "+spec.name);
  resolved.push({spec,avatar:matches[0]});
 }
 if(new Set(resolved.map(x=>x.avatar.id)).size!==specs.length||resolved.some(x=>x.avatar.id===nico.avatarRef))throw Error("Duplicate companion identity");
 const catalog=[];const portrait=async(id:string,name:string,url:unknown)=>{try{if(typeof url!=="string")return false;const u=new URL(url);if(u.protocol!=="https:"||u.username||u.password||u.port)return false;const res=await fetch(u,{redirect:"error",signal:AbortSignal.timeout(10000)});if(!res.ok||!res.headers.get("content-type")?.startsWith("image/"))return false;const bytes=Buffer.from(await res.arrayBuffer());if(bytes.length>12_000_000)return false;const sharp=(await import("sharp")).default;await mkdir("public/portraits",{recursive:true});await writeFile("public/portraits/"+uuid.parse(id)+".webp",await sharp(bytes,{limitInputPixels:30000000}).resize(640,480,{fit:"cover",position:"attention"}).webp({quality:85}).toBuffer());console.log("BALDBOSS_PORTRAIT "+JSON.stringify({id,name,bytes:bytes.length}));return true;}catch(e){console.log("BALDBOSS_PORTRAIT_UNAVAILABLE "+JSON.stringify({name,error:e instanceof Error?e.name:"unknown"}));return false;}};
 // Publication is a separate audited operation; configuration of existing Nico stays unchanged.
 console.log("BALDBOSS_LINEUP_STEP nico-publication");
 if(nico.status!=="published")throw Error("Existing default Boss must remain published");
 [nico]=await db.select().from(bosses).where(eq(bosses.id,nico.id));
 console.log("BALDBOSS_LINEUP_STEP nico-portrait");
 const rawNico=await api.getAgentRaw(STAGING_AGENT) as {previewUrl?:string};const nicoImage=await portrait(nico.id,nico.displayName,rawNico.previewUrl);
 catalog.push({id:nico.id,displayName:nico.displayName,specialization:nico.specialization,description:nico.description,isDefault:true,portraitUrl:"/portraits/"+nico.id+".webp",imageVerified:nicoImage});
 for(const {spec,avatar} of resolved){console.log("BALDBOSS_LINEUP_STEP "+spec.slug);
  const existing=await db.select().from(bosses).where(eq(bosses.slug,spec.slug));if(existing.length>1)throw Error("Duplicate registry record");
  let b=existing[0];if(b&&(b.avatarRef!==avatar.id||b.displayName!==spec.name||b.status==="archived"))throw Error("Existing registry binding differs");
  const same=agents.filter(a=>a.companionId===avatar.id||a.name===spec.name);if(same.length>1||same.some(a=>a.companionId!==avatar.id||a.name!==spec.name))throw Error("Ambiguous provider agent");
  let agentId=b?.napsterAgentId??same[0]?.id;
  if(!agentId){
   // Stock companion reuse; configuration only. No connection, recording, custom avatar generation or paid session.
   const persona="You are "+spec.name+". "+spec.persona+" Speak English. Listen through natural pauses and follow the application stage, timing, pinned rubric and authorized tools. Answer the actual question with actionable recommendations. Keep facts, assumptions, plans and validated evidence separate. Never fabricate sources, scores or agreement.";
   const created=await req("/public/agents",{companionId:avatar.id,name:spec.name,language:"en",voiceId:template.voiceId,functions:attachments,providerSettings:{instructions:persona,turnDetection:template.providerSettings?.turnDetection,noiseReduction:template.providerSettings?.noiseReduction},disableIdleTimeout:false,useWebSearch:true,mode:"conversation",tags:{baldboss:"lineup-v1"}});
   agentId=uuid.parse(created.id);console.log("BALDBOSS_AGENT_CREATED "+JSON.stringify({name:spec.name,id:agentId,companionId:avatar.id}));
  }
  const agent=await api.getAgent(agentId);if(agent.companionId!==avatar.id||agent.name!==spec.name||!sameIds(agent.functions,attachments)||agent.mode!=="conversation"||agent.disableIdleTimeout!==false||!agent.voiceId||agent.useWebSearch!==true)throw Error("Provider mapping or tool readback mismatch: "+spec.name);
  if(!b){
   const items=[];for(const [name,intent,question,research] of spec.criteria){
    const slug=spec.slug+"-"+name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/-$/,"");const [root]=await db.select().from(criteria).where(eq(criteria.slug,slug));
    let versionId=root?.currentVersionId;if(root&&!versionId)throw Error("Existing unpublished criterion requires administrator review");
    if(!versionId){const c=await saveCriterion(actor.id,{slug,name,description:intent,evaluationInstructions:intent+" Use actual context and evidence. Identify the highest-impact gap and recommend one actionable improvement; never treat a plan as completed evidence.",researchInstructions:research,requiredContext:[{key:"core",label:name,question,essential:true,applicability:"Relevant to the proposed idea; mark missing context as unknown."}],scoringBands:[{min:0,max:24.99,description:"Material known weaknesses; credible supporting evidence is absent."},{min:25,max:49.99,description:"Partial understanding with major actionable gaps."},{min:50,max:74.99,description:"Credible approach with some support and unresolved risks."},{min:75,max:100,description:"Strong, specific and well-supported approach; important risks addressed."}],evidencePolicy:{allowUnknown:true,allowNotApplicable:true,requireRationale:true,requireSourceForExternalClaim:true,noFabricatedSources:true}});await publishCriterion(actor.id,c.id,c.versionId);versionId=c.versionId;}
    items.push({criterionVersionId:versionId,weightBps:weights[items.length]});
   }
   const slug=spec.slug+"-quick-review";const [root]=await db.select().from(rubrics).where(eq(rubrics.slug,slug));let rv=root?.currentVersionId;if(root&&!rv)throw Error("Existing unpublished rubric requires administrator review");
   if(!rv){const draft=await saveRubric(actor.id,{slug,name:spec.niche+" — Quick Review",description:spec.description,evaluationInstructions:"Evaluate each pinned criterion honestly. In Improvement recommend the most consequential practical action. Unknown is not zero; distinguish plans from evidence.",improvementStrategy:baseRubric.improvementStrategy,verdictRules:baseRubric.verdictRules,reportConfig:baseRubric.reportConfig,items});await publishRubric(actor.id,draft.id,draft.versionId);rv=draft.versionId;}
   const stagePlan=defaultStagePlan();stagePlan.stages.pitch.behavior="Understand the proposal and clarify only essential missing context. Do not interrogate.";stagePlan.stages.improvement.behavior=spec.persona+" Give one specific recommendation first, explain the reason, propose a reversible plan, and record actual user agreement.";
   const persona="You are "+spec.name+". "+spec.persona+" Speak English. Listen through natural pauses and follow the application stage, timing, pinned rubric and authorized tools. Answer the actual question with actionable recommendations. Keep facts, assumptions, plans and validated evidence separate. Never fabricate sources, scores or agreement.";
   if(agent.providerSettings?.instructions!==persona)throw Error("Existing agent instructions differ; no automatic overwrite");
   b=await saveBoss(actor.id,{slug:spec.slug,displayName:spec.name,description:spec.description,specialization:spec.niche,napsterAgentId:agent.id,avatarRef:avatar.id,personaInstructions:persona,rubricVersionId:rv,researchConfig:{enabled:true},meetingPolicyOverride:{pitchSeconds:45,improvementSeconds:60,verdictSeconds:15,assessmentTargetSeconds:15,assessmentHardTimeoutSeconds:30,pitchExtensionSeconds:60,pitchMaxExtensions:3,pitchWarningSeconds:10,allowVoiceDraftChanges:true,stagePlan,endingPolicy:{...defaultEndingPolicy,protectOneChallenge:true}}});
  }
  if(b.status==="draft")await changeBossStatus(actor.id,b.id,"publish");
  const [after]=await db.select().from(bosses).where(eq(bosses.id,b.id));const image=await portrait(after.id,after.displayName,avatar.previewUrl)||await portrait(after.id,after.displayName,(await api.getAgentRaw(agent.id) as {previewUrl?:string}).previewUrl);
  console.log("BALDBOSS_LINEUP_VERIFIED "+JSON.stringify({id:after.id,name:after.displayName,agent:agent.id,companion:avatar.id,niche:after.specialization,rubric:after.rubricVersionId,revision:after.configRevision,status:after.status,sync:(after.researchConfig as {syncStatus?:string}).syncStatus,attachments:attachments.length,image}));
  catalog.push({id:after.id,displayName:after.displayName,specialization:after.specialization,description:after.description,isDefault:after.isDefault,portraitUrl:"/portraits/"+after.id+".webp",imageVerified:image});
 }
 await writeFile("/tmp/baldboss-launch-catalog.json",JSON.stringify(catalog));await verifyClearProviderInventory(api.listSessions);
 console.log("BALDBOSS_LINEUP_COMPLETE "+JSON.stringify({count:catalog.length,allImages:catalog.every(c=>c.imageVerified),noConnectionsCreated:true}));
}
run().catch(e=>{const message=e instanceof Error?e.message:"";const code=(e as {code?:unknown;cause?:{code?:unknown}})?.cause?.code??(e as {code?:unknown})?.code;console.error("BALDBOSS_LINEUP_FAILURE_DIAG",JSON.stringify({code:typeof code==="string"&&/^[A-Z0-9_]{2,40}$/.test(code)?code:null,summary:message.length<200&&/^[A-Za-z0-9 .,:;()_&-]+$/.test(message)?message:null,frames:e instanceof Error?e.stack?.split("\n").slice(1,5).map(x=>x.replace(/\?.*$/,"")):[]}));console.error("BALDBOSS_LINEUP_BLOCKED",e instanceof Error&&/^(?:Exact staging|Staging not|Approved administrator|Existing Boss|Tool or voice|Published reference|Provider (?:create|read) HTTP [0-9]+|Incomplete agent|Exact stock|Duplicate companion|Duplicate registry|Existing registry|Ambiguous provider|Provider mapping or tool|Existing unpublished|Existing agent instructions)/.test(e.message)?e.message:e instanceof Error?e.name:"unknown");process.exitCode=1});
