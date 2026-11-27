// Explicit isolated-preview operational probe. No connections, mutations, or secret logging.
const required=["NAPSTER_API","QSTASH_TOKEN","QSTASH_CURRENT_SIGNING_KEY","QSTASH_NEXT_SIGNING_KEY","BALDBOSS_DEADLINE_URL","BALDBOSS_CALLBACK_AUTOMATION_SECRET","BALDBOSS_TOOL_CALLBACK_SECRET","CLERK_SECRET_KEY","DATABASE_URL"];
const out=(label,data)=>console.log("BALDBOSS_OPS "+label+" "+JSON.stringify(data));
if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||process.env.VERCEL_GIT_COMMIT_REF!=="live-hardening"){throw Error("Isolated live-hardening preview required");}
out("presence",Object.fromEntries([...required,"BALDBOSS_TEST_CLERK_IDS","ADMIN_USER_IDS","BALDBOSS_TEST_RESERVATION_POLICY","QSTASH_URL"].map(k=>[k,!!process.env[k]])));
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(x)?x:null;
const items=x=>Array.isArray(x)?x:Array.isArray(x?.items)?x.items:null;
const napster="https://napster-api.napster.com";
const nq=async(label,path,select)=>{
 try{const r=await fetch(napster+path,{headers:{"X-Api-Key":process.env.NAPSTER_API,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!r.ok){out(label,{status:r.status});return;}const j=await r.json();out(label,{status:r.status,...select(j)});}
 catch(e){out(label,{error:e?.name??"Error"});}
};
await nq("agents","/public/agents",j=>({count:items(j)?.length??null,nico:items(j)?.filter(a=>a.name==="Nico Dramma").map(a=>({id:id(a.id),companionId:id(a.companionId),mode:a.mode,voiceId:id(a.voiceId),useWebSearch:a.useWebSearch}))??[]}));
await nq("historicalAgent","/public/agents/e7885820-0de2-4b21-8fa2-d033295b4888",j=>({id:id(j.id),companionId:id(j.companionId),functions:Array.isArray(j.functions)?j.functions.map(id):[]}));
await nq("stock","/public/companions/napster-stock?search=Nico%20Dramma&pageSize=100",j=>({count:items(j)?.length??null,results:items(j)?.filter(a=>/nico/i.test(String(a.name??a.displayName??""))).map(a=>({id:id(a.id),name:a.name??a.displayName}))??[]}));
await nq("tools","/public/functions",j=>({count:items(j)?.length??null,functions:items(j)?.map(a=>({id:id(a.id),name:id(a.data?.name??a.name)}))??[]}));
await nq("sessions","/public/sessions?pageSize=1&pageIndex=0",j=>({count:items(j)?.length??null,totalCount:typeof j.totalCount==="number"?j.totalCount:null}));
try{const q=new URL(process.env.QSTASH_URL||"https://qstash.upstash.io");
 if(q.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(q.hostname)||q.username||q.password||q.port||q.search||q.hash||q.pathname!=="/")throw Error("Invalid QStash origin");
 const r=await fetch(q.origin+"/v2/schedules",{headers:{Authorization:"Bearer "+process.env.QSTASH_TOKEN},redirect:"error",signal:AbortSignal.timeout(15000)});
 out("qstash",{status:r.status,regionHost:q.hostname,count:r.ok?items(await r.json())?.length??null:null});
}catch(e){out("qstash",{error:e?.name??"Error"});}

/* One explicitly authorized activation attempt. No paid sessions, no database writes. */
import {randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {join} from "node:path";
import ts from "typescript";
import {z} from "zod";
import {neon} from "@neondatabase/serverless";
const previewOrigin="https://baldboss-git-live-hardening-boskit.vercel.app",productionOrigin="https://baldboss-boskit.vercel.app";
const db=neon(process.env.DATABASE_URL);
const probeId="c2ad85c7-32b9-4f51-8182-9e706a7bdb4b";
const [probeRow]=await db`SELECT count(*)::int AS count FROM sessions WHERE id=${probeId}`;
if(probeRow.count!==0)throw Error("Probe session must not exist");
const callBody=JSON.stringify({item_id:"ops-probe",call_id:"ops-probe",name:"get_session_state",arguments:{},metadata:{tags:{baldbossSession:probeId}}});
const bypass=process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET,toolSecret=process.env.BALDBOSS_TOOL_CALLBACK_SECRET;
const sanitizedError=async(r)=>{
 let s=(await r.text()).slice(0,5000);
 for(const value of [process.env.NAPSTER_API,process.env.QSTASH_TOKEN,process.env.QSTASH_CURRENT_SIGNING_KEY,process.env.QSTASH_NEXT_SIGNING_KEY,process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET,process.env.BALDBOSS_TOOL_CALLBACK_SECRET,process.env.CLERK_SECRET_KEY,process.env.DATABASE_URL])if(value)s=s.split(value).join("[REDACTED]");
 try{const j=JSON.parse(s);const pick=x=>typeof x==="string"?x.slice(0,400):undefined;if(Array.isArray(j))return j.map(x=>({code:pick(x.code),description:pick(x.description),type:pick(x.type)}));return {error:pick(j.error),message:pick(j.message),title:pick(j.title),detail:pick(j.detail),code:pick(j.code),description:pick(j.description),errors:j.errors&&typeof j.errors==="object"?Object.fromEntries(Object.entries(j.errors).map(([k,v])=>[k,Array.isArray(v)?v.map(pick):pick(v)])):undefined};}catch{return {message:s.slice(0,400)};}
};
const post=async(url,body,headers)=>fetch(url,{method:"POST",body,headers:{"Content-Type":"application/json",...headers},redirect:"manual",signal:AbortSignal.timeout(12000)});
let productionToolAuth=false;
for(const [label,origin] of [["preview",previewOrigin],["production",productionOrigin]]){
 try{
  const url=origin+"/api/internal/provider-tool";
  const noBypass=await post(url,callBody,{"x-baldboss-tool-secret":"invalid"});
  const bad=await post(url,callBody,{"x-vercel-protection-bypass":bypass,"x-baldboss-tool-secret":"invalid"});
  const good=await post(url,callBody,{"x-vercel-protection-bypass":bypass,"x-baldboss-tool-secret":toolSecret});
  out("tool_auth_"+label,{withoutBypass:noBypass.status,invalidSecret:bad.status,validSecretUnknownSession:good.status});
  if(label==="production")productionToolAuth=bad.status===401&&good.status===409;
 }catch(e){out("tool_auth_"+label,{error:e?.name??"Error"});}
}
try{
 const q=new URL(process.env.QSTASH_URL);
 if(q.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(q.hostname)||q.username||q.password||q.port||q.search||q.hash||q.pathname!=="/")throw Error("Invalid QStash origin");
 const dest=process.env.BALDBOSS_DEADLINE_URL;
 if(dest!==previewOrigin+"/api/internal/deadline")throw Error("Unsafe preview destination");
 const qa={Authorization:"Bearer "+process.env.QSTASH_TOKEN};
 const bad=await post(dest,"{}",{"x-vercel-protection-bypass":bypass,"Upstash-Signature":"invalid"});
 out("deadline_invalid_signature",{status:bad.status});
 if(bad.status!==401)throw Error("Deadline authentication unavailable");
 const logPath=q.origin+"/v2/logs?messageId=msg_7YoJxFpwkEy5zBp3evZ18cjpd8MxXmgeMNKutiu3EKdgMBpw8A3oz";
 const logs=async()=>{const r=await fetch(logPath,{headers:qa,signal:AbortSignal.timeout(10000),redirect:"error"});if(!r.ok)throw Error("QStash logs HTTP "+r.status);return (await r.json()).logs??[];};
 const prior=await logs();
 let messageId="msg_7YoJxFpwkEy5zBp3evZ18cjpd8MxXmgeMNKutiu3EKdgMBpw8A3oz";out("deadline_log_initial",{count:prior.length,events:prior.map(e=>({time:e.time,state:e.state,responseStatus:e.responseStatus}))});
 if(!messageId){
  const tickAt=Math.floor(Date.now()/1000)+5;
  const job={sessionId:probeId,generation:"02f1e15f-5c38-4edc-9ef6-35bbf1be0585",deadline:tickAt+120,tickAt};
  const r=await post(q.origin+"/v2/publish/"+dest,JSON.stringify(job),{...qa,"Upstash-Not-Before":String(tickAt),"Upstash-Retries":"0","Upstash-Deduplication-Id":"baldboss-ops-probe-20261127","Upstash-Label":"baldboss-ops-probe-20261127","Upstash-Redact-Fields":"header[x-vercel-protection-bypass]","Upstash-Forward-x-vercel-protection-bypass":bypass});
  out("deadline_publish",{status:r.status,scheduledAt:tickAt});
  if(!r.ok){out("deadline_publish_rejection",{status:r.status,details:await sanitizedError(r)});throw Error("QStash publish HTTP "+r.status);}
  messageId=(await r.json()).messageId;
 }
 for(let i=0;i<5;i++){
  const entries=(await logs()).filter(e=>e.messageId===messageId);
  out("deadline_delivery",{messageId,events:entries.map(e=>({time:e.time,state:e.state,responseStatus:e.responseStatus}))});
  if(entries.some(e=>e.responseStatus===200||e.state==="DELIVERED"||e.state==="FAILED"))break;
  await new Promise(r=>setTimeout(r,3000));
 }
}catch(e){out("deadline_probe_error",{error:e?.message?.startsWith("QStash")?e.message:e?.name??"Error"});}
const api=async(method,path,body)=>{
 const r=await fetch(napster+path,{method,headers:{"X-Api-Key":process.env.NAPSTER_API,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!r.ok){out("provider_rejection",{method,path,status:r.status,details:await sanitizedError(r)});throw Error(method+" "+path+" HTTP "+r.status);}
 return r.status===204?null:await r.json();
};
const list=j=>{const a=items(j);if(!a)throw Error("Unexpected provider list");return a;};
const safeId=x=>{if(!id(x))throw Error("Invalid provider ID");return x;};
try{
 const stock=list(await api("GET","/public/companions/napster-stock?search=Nico%20Dramma&pageSize=100"));
 out("stock_verified_candidates",{results:stock.map(a=>({id:id(a.id),firstName:a.firstName,lastName:a.lastName,name:a.name,displayName:a.displayName}))});
 const candidates=stock.filter(a=>a.name==="Nico Dramma"||a.displayName==="Nico Dramma"||[a.firstName,a.lastName].join(" ")==="Nico Dramma");
 if(candidates.length!==1)throw Error("Nico stock identity unresolved");
 const companionId=safeId(candidates[0].id);
 const [boss]=await db`SELECT persona_instructions, config_revision, research_config FROM bosses WHERE slug='nico-dramma'`;
 if(!boss?.persona_instructions)throw Error("Existing Nico persona missing");
 const config={name:"Nico Dramma",companionId,voiceId:"alloy",mode:"conversation",disableIdleTimeout:false,useWebSearch:false,providerSettings:{instructions:boss.persona_instructions}};
 const agents=list(await api("GET","/public/agents"));
 const matching=agents.filter(a=>a.name===config.name);
 if(matching.length>1)throw Error("Duplicate Nico agents; no mutation");
 let agent=matching[0]??await api("POST","/public/agents",{...config,tags:{application:"baldboss",role:"nico-dramma"}});
 let a=await api("GET","/public/agents/"+safeId(agent.id));
 const matched=a.companionId===companionId&&a.voiceId==="alloy"&&a.mode==="conversation"&&a.disableIdleTimeout===false&&a.useWebSearch===false&&a.providerSettings?.instructions===config.providerSettings.instructions;
 out("nico_readback",{id:a.id,companionId:a.companionId,voiceId:a.voiceId,mode:a.mode,personaMatches:a.providerSettings?.instructions===config.providerSettings.instructions,searchEnabled:a.useWebSearch,idleTimeoutDisabled:a.disableIdleTimeout,matched,existing:matching.length===1});
 if(!matched)throw Error("Nico configuration mismatch");
 if(!productionToolAuth)throw Error("Production tool authentication unverified");
 // Generate provider tool parameters from the existing application registry, not a second schema.
 const dir=mkdtempSync(join(process.cwd(),"scripts/.ops-registry-"));
 let registry;
 try{
  for(const file of ["contracts","tool-contracts"]){
   const source=readFileSync(join(process.cwd(),"src/integrations/napster/"+file+".ts"),"utf8").replace(/from "\.\/contracts"/g,'from "./contracts.mjs"');
   const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
   writeFileSync(join(dir,file+".mjs"),compiled);
  }
  registry=(await import(pathToFileURL(join(dir,"tool-contracts.mjs")).href)).toolRegistry;
  const descriptions={
   get_session_state:"Read authoritative session stage, context, revisions and evidence. Call before acting or assessing.",
   get_evaluation_rubric:"Read the pinned evaluation rubric and criterion IDs. Call before any assessment.",
   update_context:"Record a user-provided fact using a known rubric context key. Never invent information.",
   record_evidence:"Record actual research evidence and its real source URL when available. Never fabricate citations.",
   request_stage_transition:"Offer a structured proposal candidate for the pitch. Only the application freezes proposals and transitions.",
   request_stage_extension:"Request extra pitch time; the user must use the application control. Do not claim an extension was applied.",
   submit_assessment:"Submit structured criterion-level assessment for the pinned phase and evidence. Unknown scores must remain null.",
   propose_change:"Propose one concrete revision for explicit user acceptance. Do not treat a proposal as accepted.",
   resolve_change:"User confirmation is required in the application. Never claim a change was accepted by the tool.",
   finalize_review:"Retrieve an existing report ID in Verdict only. The application owns finalization.",
   focus_review_panel:"Reference a valid pinned rubric item when discussing a criterion."
  };
  const existing=list(await api("GET","/public/functions?pageSize=100"));
  const ids=[];
  for(const [name,schema] of Object.entries(registry)){
   const parameters=z.toJSONSchema(schema);delete parameters.$schema;if(!parameters.required?.length){parameters.properties={request:{type:"string",enum:["read"],description:"Use read to request the current session information."}};parameters.required=["request"];}
   const url=productionOrigin+"/api/internal/provider-tool";
   const input={data:{name,description:descriptions[name],parameters},flow:"explicit",url,headers:{"x-baldboss-tool-secret":toolSecret,"x-vercel-protection-bypass":bypass},receiveMessages:false,prompt:descriptions[name],tags:{application:"baldboss"}};
   const matches=existing.filter(f=>f.data?.name===name);if(matches.length>1)throw Error("Duplicate tool "+name);
   let tool=matches[0];
   if(!tool)tool=await api("POST","/public/functions",input);
   const full=await api("GET","/public/functions/"+safeId(tool.id));
   const compatible=full.data?.name===name&&full.flow==="explicit"&&full.url===url&&full.headers?.["x-baldboss-tool-secret"]===toolSecret&&full.headers?.["x-vercel-protection-bypass"]===bypass;
   out("tool_readback",{name,id:full.id,compatible,existing:matches.length===1});
   if(!compatible)throw Error("Tool compatibility unresolved: "+name);
   ids.push(full.id);
  }
  if(ids.length!==Object.keys(registry).length)throw Error("Tool set incomplete");
  const prior=a.functions??[];
  if(ids.some(x=>!prior.includes(x)))await api("PATCH","/public/agents/"+a.id,{functions:[...new Set([...prior,...ids])]});
  a=await api("GET","/public/agents/"+a.id);
  out("nico_attachment",{id:a.id,attached:ids.filter(x=>a.functions?.includes(x)).length,expected:ids.length,functions:a.functions??[]});
 }finally{rmSync(dir,{recursive:true,force:true});}
}catch(e){out("activation_error",{error:/^(GET|POST|PATCH) \/public\/[A-Za-z0-9_?=&%./-]+ HTTP \d+$/.test(e?.message??"")?e.message:(e?.message??"").startsWith("Duplicate")||/^(Nico|Production tool|Tool compatibility|Existing Nico|Tool set)/.test(e?.message??"")?e.message:e?.name??"Error"});}
