import {eq,and,asc,desc} from "drizzle-orm";
import {mkdir,writeFile} from "node:fs/promises";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,rubrics,rubricVersions,users} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
import {stagingConfigurationIssue,STAGING_BOSS,STAGING_AGENT,stagingHandoffVerified,STAGING_ORIGIN} from "../src/modules/sessions/execution-policy";
import {inspectAgent} from "../src/modules/bosses/configuration";
import {z} from "zod";
import {updateBossPresentation} from "../src/modules/admin/studio.server";
async function run(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging only");
 const db=getDatabase(),api=getNapsterReadClient();const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled!==false||g.reserveReservedMicrousd!==0n||!stagingHandoffVerified(g.usagePolicy))throw Error("Staging not locked and settled");
 await verifyClearProviderInventory(api.listSessions);
 // Apply only the owner-requested metadata correction on the exact untouched publication revision.
 const [original]=await db.select().from(bosses).where(eq(bosses.id,STAGING_BOSS));
 if(original?.configRevision===18&&original.status==="published"&&original.specialization==="Product evaluation"&&original.napsterAgentId===STAGING_AGENT){
  const allowed=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(v=>v.trim()),adminIds=(process.env.ADMIN_USER_IDS??"").split(",").map(v=>v.trim());
  const admins=await db.select().from(users).where(and(eq(users.role,"admin"),eq(users.status,"active")));const actor=admins.find(u=>allowed.includes(u.clerkUserId)&&adminIds.includes(u.clerkUserId));if(!actor)throw Error("Approved admin required");
  await updateBossPresentation(actor.id,original.id,18,"Product & Startup");
 }
 const template=await api.getAgent(STAGING_AGENT);const attachments=template.functions??[];if(attachments.length!==11)throw Error("Tool template unavailable");
 const list=await db.select({b:bosses}).from(bosses).innerJoin(rubricVersions,eq(bosses.rubricVersionId,rubricVersions.id)).innerJoin(rubrics,eq(rubricVersions.rubricId,rubrics.id)).where(and(eq(bosses.status,"published"),eq(rubricVersions.status,"published"),eq(rubrics.status,"published"))).orderBy(desc(bosses.isDefault),asc(bosses.displayName),asc(bosses.id));
 const catalog=[];await mkdir("public/portraits",{recursive:true});
 for(const {b} of list){
  const a=await api.getAgent(b.napsterAgentId),raw=await api.getAgentRaw(b.napsterAgentId) as {previewUrl?:string};
  const verified=inspectAgent({...b,researchConfig:{enabled:(b.researchConfig as {enabled?:boolean}).enabled===true}},a);
  if(verified.researchConfig.syncStatus!=="matched"||a.companionId!==b.avatarRef||a.functions?.length!==attachments.length||a.functions.some(id=>!attachments.includes(id)))throw Error("Provider mapping or attachments mismatch");
  let imageVerified=false;try{const u=new URL(raw.previewUrl??"");if(u.protocol!=="https:"||u.username||u.password||u.port)throw Error("Invalid preview");const res=await fetch(u,{redirect:"error",signal:AbortSignal.timeout(10000)});if(!res.ok||!res.headers.get("content-type")?.startsWith("image/"))throw Error("Preview unavailable");const bytes=Buffer.from(await res.arrayBuffer());if(bytes.length>12_000_000)throw Error("Preview too large");const sharp=(await import("sharp")).default;await writeFile("public/portraits/"+z.uuid().parse(b.id)+".webp",await sharp(bytes,{limitInputPixels:30000000}).resize(640,480,{fit:"cover",position:"attention"}).webp({quality:85}).toBuffer());imageVerified=true;}catch{/* transparent unavailable fallback */}
  console.log("BALDBOSS_LINEUP_VERIFIED "+JSON.stringify({id:b.id,name:b.displayName,agent:b.napsterAgentId,companion:b.avatarRef,niche:b.specialization,rubric:b.rubricVersionId,revision:b.configRevision,status:b.status,sync:verified.researchConfig.syncStatus,attachments:a.functions.length,image:imageVerified}));
  catalog.push({id:b.id,displayName:b.displayName,specialization:b.specialization,description:b.description,isDefault:b.isDefault,portraitUrl:"/portraits/"+b.id+".webp",imageVerified});
 }
 await writeFile("/tmp/baldboss-launch-catalog.json",JSON.stringify(catalog));console.log("BALDBOSS_LINEUP_COMPLETE "+JSON.stringify({count:catalog.length,allImages:catalog.every(c=>c.imageVerified),noConnectionsCreated:true}));
}
run().catch(e=>{console.error("BALDBOSS_CATALOG_REFRESH_FAILED",e instanceof Error?e.name:"unknown",e instanceof Error&&/^(?:Exact staging|Staging not|Approved admin|Tool template|Provider mapping)/.test(e.message)?e.message:"redacted");process.exitCode=1});
