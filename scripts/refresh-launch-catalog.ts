import {eq,and,asc,desc,isNotNull} from "drizzle-orm";
import {mkdir,writeFile,stat} from "node:fs/promises";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,rubrics,rubricVersions,users,sessions} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
import {stagingConfigurationIssue,STAGING_BOSS,STAGING_AGENT,stagingHandoffVerified,STAGING_ORIGIN} from "../src/modules/sessions/execution-policy";
import {inspectAgent} from "../src/modules/bosses/configuration";
import {z} from "zod";
import {updateBossPresentation} from "../src/modules/admin/studio.server";
async function run(){
 const readOnly=process.argv.includes("--read-only-staging");
 const production=process.env.VERCEL_ENV==="production"&&process.env.VERCEL_GIT_REPO_OWNER==="boskitdev"&&process.env.VERCEL_GIT_REPO_SLUG==="baldboss"&&process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"&&process.env.BALDBOSS_RUN_DB_TESTS!=="1"&&["ep-dawn-breeze-bbmk6a0n.c-15.us-east-1.aws.neon.tech","ep-dawn-breeze-bbmk6a0n-pooler.c-15.us-east-1.aws.neon.tech"].includes(new URL(process.env.DATABASE_URL??"https://invalid").hostname);
 if(!production&&stagingConfigurationIssue()!==null)throw Error("Exact staging or locked production only");
 const db=getDatabase(),api=getNapsterReadClient();const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||(!readOnly&&(g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled===true||g.reserveReservedMicrousd!==0n||g.publicReservedMicrousd!==0n))||(readOnly&&production)||(production?(g.usagePolicy as {stagingHandoff?:{productionBudgetLocked?:boolean};publicExecution?:unknown}).stagingHandoff?.productionBudgetLocked!==true||(g.usagePolicy as {publicExecution?:unknown}).publicExecution!=null:!stagingHandoffVerified(g.usagePolicy)))throw Error("Catalog environment not locked and settled");
 if(!readOnly)await verifyClearProviderInventory(api.listSessions);
 // Apply only the owner-requested metadata correction on the exact untouched publication revision.
 const [original]=await db.select().from(bosses).where(eq(bosses.id,STAGING_BOSS));
 if(!readOnly&&!production&&original?.configRevision===18&&original.status==="published"&&original.specialization==="Product evaluation"&&original.napsterAgentId===STAGING_AGENT){
  const allowed=(process.env.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(v=>v.trim()),adminIds=(process.env.ADMIN_USER_IDS??"").split(",").map(v=>v.trim());
  const admins=await db.select().from(users).where(and(eq(users.role,"admin"),eq(users.status,"active")));const actor=admins.find(u=>allowed.includes(u.clerkUserId)&&adminIds.includes(u.clerkUserId));if(!actor)throw Error("Approved admin required");
  await updateBossPresentation(actor.id,original.id,18,"Product & Startup");
 }
 const template=await api.getAgent(STAGING_AGENT);const attachments=template.functions??[];if(![11,12].includes(attachments.length))throw Error("Tool template unavailable");
 const list=await db.select({b:bosses}).from(bosses).innerJoin(rubricVersions,eq(bosses.rubricVersionId,rubricVersions.id)).innerJoin(rubrics,eq(rubricVersions.rubricId,rubrics.id)).where(and(eq(bosses.status,"published"),eq(rubricVersions.status,"published"),eq(rubrics.status,"published"))).orderBy(desc(bosses.isDefault),asc(bosses.displayName),asc(bosses.id));
 const functions=await Promise.all(attachments.map(id=>api.getFunction(id)));if(new Set(functions.map(f=>f.data.name)).size!==functions.length||attachments.length===12&&!functions.some(f=>f.data.name==="set_session_title"))throw Error("Title tool inventory mismatch");console.log("BALDBOSS_TITLE_TOOL_ATTACHMENT "+JSON.stringify({registered:functions.some(f=>f.data.name==="set_session_title"),total:functions.length}));
 const expected="https://baldboss-boskit.vercel.app/api/internal/provider-tool";
 console.log("BALDBOSS_RELEASE_CALLBACK_AUDIT "+JSON.stringify({production,total:functions.length,productionRouted:functions.filter(f=>f.url===expected).length,stagingRouted:functions.filter(f=>f.url===STAGING_ORIGIN+"/api/internal/provider-tool").length,explicit:functions.filter(f=>f.flow==="explicit").length,secretMatches:functions.filter(f=>f.headers?.["x-baldboss-tool-secret"]===process.env.BALDBOSS_TOOL_CALLBACK_SECRET).length,automationMatches:functions.filter(f=>f.headers?.["x-vercel-protection-bypass"]===process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET).length}));
 if(readOnly&&functions.some(f=>f.url!==STAGING_ORIGIN+"/api/internal/provider-tool"||f.flow!=="explicit"||f.headers?.["x-baldboss-tool-secret"]!==process.env.BALDBOSS_TOOL_CALLBACK_SECRET||f.headers?.["x-vercel-protection-bypass"]!==process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET))throw Error("Staging callback routing mismatch");
 const catalog=[];await mkdir("public/portraits",{recursive:true});
 for(const {b} of list){
  const a=await api.getAgent(b.napsterAgentId),raw=await api.getAgentRaw(b.napsterAgentId) as {previewUrl?:string};
  const verified=inspectAgent({...b,researchConfig:{enabled:(b.researchConfig as {enabled?:boolean}).enabled===true}},a);
  if(readOnly){let channel:Record<string,unknown>|null=null,channelStatus="read";try{channel=await api.getAgentChannel(a.id) as Record<string,unknown>;}catch(e){channelStatus=(e as {status?:number}).status===404?"absent":"unavailable";}const override=typeof channel?.useWebSearch==="boolean"?channel.useWebSearch:null;console.log("BALDBOSS_RESEARCH_CHANNEL_READBACK "+JSON.stringify({name:b.displayName,revision:b.configRevision,configured:(b.researchConfig as {enabled?:boolean}).enabled===true,agent:a.useWebSearch??null,channel:override,channelStatus,effective:channelStatus==="unavailable"?null:override??a.useWebSearch??null}));}
  if(verified.researchConfig.syncStatus!=="matched"||a.companionId!==b.avatarRef||a.functions?.length!==attachments.length||a.functions.some(id=>!attachments.includes(id)))throw Error("Provider mapping or attachments mismatch");
  const dest="public/portraits/"+z.uuid().parse(b.id)+".webp";
  let imageVerified=false;
  const tryPortrait=async(value:unknown,label:string)=>{try{if(typeof value!=="string")return false;const u=new URL(value);if(u.protocol!=="https:"||u.username||u.password||u.port)throw Error("Invalid preview");
   let res=await fetch(u,{redirect:"manual",signal:AbortSignal.timeout(10000)});
   if(res.status>=300&&res.status<400){const loc=res.headers.get("location");if(!loc)throw Error("Missing redirect");const target=new URL(loc,u);if(target.origin!==u.origin||target.username||target.password)throw Error("Cross-origin redirect");res=await fetch(target,{redirect:"error",signal:AbortSignal.timeout(10000)});}
   const type=res.headers.get("content-type")??"";console.log("BALDBOSS_PORTRAIT_HTTP "+JSON.stringify({name:b.displayName,label,status:res.status,type:type.split(";")[0],host:u.hostname}));
   if(!res.ok||Number(res.headers.get("content-length")??0)>12000000)throw Error("Preview unavailable");const bytes=Buffer.from(await res.arrayBuffer());if(bytes.length>12000000)throw Error("Preview too large");const sharp=(await import("sharp")).default;const image=await sharp(bytes,{limitInputPixels:30000000}).resize({width:960,height:960,fit:"inside",withoutEnlargement:true}).webp({quality:85}).toBuffer();await writeFile(dest,image);return true;
  }catch(e){console.log("BALDBOSS_PORTRAIT_ATTEMPT "+JSON.stringify({name:b.displayName,label,error:e instanceof Error?e.name:"unknown"}));return false;}};
  imageVerified=await tryPortrait(raw.previewUrl,"agent");
  if(!imageVerified&&b.displayName==="Brian Dole"){
   const response=await fetch("https://napster-api.napster.com/public/companions/napster-stock?pageSize=100&pageIndex=0&search=Dole",{headers:{"X-Api-Key":process.env.NAPSTER_API!,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});
   if(response.ok){const body=await response.json();const matches=(body.items??[]).filter((x:{id:string;firstName:string;lastName:string})=>x.id===b.avatarRef&&x.firstName+" "+x.lastName===b.displayName);if(matches.length===1){const stock=matches[0];console.log("BALDBOSS_STOCK_MEDIA_FIELDS "+JSON.stringify({name:b.displayName,keys:Object.keys(stock).filter(k=>/image|preview|thumb|photo|avatar|video/i.test(k))}));for(const key of ["previewUrl","thumbnailUrl","imageUrl","portraitUrl","photoUrl"]){if(await tryPortrait(stock[key],"stock:"+key)){imageVerified=true;break;}}}}
   if(!imageVerified){try{imageVerified=(await stat(dest)).size>0;}catch{}}
  }
  console.log("BALDBOSS_LINEUP_VERIFIED "+JSON.stringify({id:b.id,name:b.displayName,agent:b.napsterAgentId,companion:b.avatarRef,niche:b.specialization,rubric:b.rubricVersionId,revision:b.configRevision,status:b.status,sync:verified.researchConfig.syncStatus,attachments:a.functions.length,image:imageVerified}));
  catalog.push({id:b.id,displayName:b.displayName,specialization:b.specialization,description:b.description,isDefault:b.isDefault,portraitUrl:"/portraits/"+b.id+".webp",imageVerified});
 }
 if(readOnly){const recent=await db.select({id:sessions.id,providerId:sessions.providerConnectionId}).from(sessions).where(and(isNotNull(sessions.providerConnectionId),isNotNull(sessions.reconciledAt))).orderBy(desc(sessions.createdAt)).limit(25);let inspected=0,failed=0,totalToolCalls=0,explicitSearchNames=0,recordEvidenceCalls=0;const names:Record<string,number>={};for(let n=0;n<recent.length;n+=5){await Promise.all(recent.slice(n,n+5).map(async s=>{try{const items=await api.getSessionItems(s.providerId!,8000);const calls:Record<string,number>={};for(const item of items){if(!item||typeof item!=="object")continue;const x=item as {type?:string;toolCall?:{name?:string};functionCall?:{name?:string};name?:string};if(!/^(toolcall|tool_call|functioncall|function_call)$/i.test(x.type??""))continue;const name=x.toolCall?.name??x.functionCall?.name??x.name;if(typeof name==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(name)){calls[name]=(calls[name]??0)+1;names[name]=(names[name]??0)+1;}else calls.unknown=(calls.unknown??0)+1;}const search=Object.entries(calls).filter(([name])=>/search|browse|internet/i.test(name)).reduce((sum,[,count])=>sum+count,0),count=Object.values(calls).reduce((a,b)=>a+b,0);inspected++;totalToolCalls+=count;explicitSearchNames+=search;recordEvidenceCalls+=calls.record_evidence??0;console.log("BALDBOSS_RESEARCH_HISTORY "+JSON.stringify({sessionId:s.id,toolCalls:count,explicitSearchNames:search,recordEvidenceCalls:calls.record_evidence??0}));}catch{failed++;}}));}console.log("BALDBOSS_RESEARCH_HISTORY_SUMMARY "+JSON.stringify({inspected,failed,totalToolCalls,explicitSearchNames,recordEvidenceCalls,toolNames:names,noConnectionsCreated:true}));}
 await writeFile("/tmp/baldboss-launch-catalog.json",JSON.stringify(catalog));console.log("BALDBOSS_LINEUP_COMPLETE "+JSON.stringify({count:catalog.length,allImages:catalog.every(c=>c.imageVerified),noConnectionsCreated:true}));
}
run().catch(e=>{console.error("BALDBOSS_CATALOG_REFRESH_FAILED",e instanceof Error?e.name:"unknown",e instanceof Error&&/^(?:Exact staging|Staging not|Approved admin|Tool template|Provider mapping)/.test(e.message)?e.message:"redacted");process.exitCode=1});
