import {readFileSync} from "node:fs";
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="maintenance-title-registration-20261201"||process.env.VERCEL_GIT_REPO_OWNER!=="boskitdev"||process.env.VERCEL_GIT_REPO_SLUG!=="baldboss")throw Error("Maintenance branch only");
const key=process.env.NAPSTER_API,secret=process.env.BALDBOSS_TOOL_CALLBACK_SECRET,bypass=process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET;
if(!key||!secret||!bypass)throw Error("Required preview credentials missing");
const url="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/provider-tool",headers={"x-baldboss-tool-secret":secret,"x-vercel-protection-bypass":bypass};
const defs=JSON.parse(readFileSync(new URL("../src/integrations/napster/tool-definitions.json",import.meta.url),"utf8")),def=defs.set_session_title;
const agents={"Brian Dole":"014f9203-ccd9-4dca-8a42-8773cf69cd37","KAROX Lehmann":"8f9a9271-b35c-473b-bf29-f8bce0533e5a","KDR Diallo":"39548e4b-3888-4f76-9f29-e738bd784633","Nico Dramma":"6a571641-715a-4233-a916-fa49ecc9de0b","Rui Vértice":"ab784433-97ef-4d92-85a1-1885c203d4f6","Tesek Ibarra":"34ad59db-56cb-4813-b77a-a568971aad77"};
const names=["get_session_state","get_evaluation_rubric","update_context","record_evidence","request_stage_transition","request_stage_extension","submit_assessment","propose_change","resolve_change","finalize_review","focus_review_panel"];
async function request(path,method="GET",body,allow404=false){const res=await fetch("https://napster-api.napster.com"+path,{method,headers:{"X-Api-Key":key,Accept:"application/json",...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000),redirect:"error"});if(allow404&&res.status===404)return null;if(!res.ok)throw Error(method+" "+path.split("?")[0]+" HTTP "+res.status);return res.json();}
const fn=id=>request("/public/functions/"+encodeURIComponent(id)),agent=id=>request("/public/agents/"+encodeURIComponent(id)),channel=id=>request("/public/agents/"+encodeURIComponent(id)+"/channels/webrtc","GET",undefined,true);
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==="object")return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function route(f){return f.flow==="explicit"&&f.url===url&&f.headers?.["x-baldboss-tool-secret"]===secret&&f.headers?.["x-vercel-protection-bypass"]===bypass;}
function title(f){if(!f?.id||f.data?.name!=="set_session_title"||!route(f)||!same(f.data.parameters,def.parameters)||f.prompt!==def.prompt||f.data.description!==def.description||f.receiveMessages===true)throw Error("Existing title tool differs; no overwrite");return f;}
async function list(){const all=[];for(let i=0;i<20;i++){const p=await request("/public/functions?pageSize=100&pageIndex="+i);if(!Array.isArray(p.items))throw Error("Invalid catalog");all.push(...p.items);if(p.items.length<100||all.length===p.totalCount)return all;}throw Error("Catalog pagination limit");}
let matches=(await list()).filter(f=>f.data?.name==="set_session_title");if(matches.length>1)throw Error("Duplicate title tool");
let target=matches.length?title(await fn(matches[0].id)):null;
const baseline=[];
for(const [name,id] of Object.entries(agents)){const a=await agent(id),c=await channel(id);if(a.id!==id||!Array.isArray(a.functions)||new Set(a.functions).size!==a.functions.length)throw Error("Invalid agent attachment list "+name);
const fs=await Promise.all(a.functions.map(fn));if(fs.some(f=>!route(f))||!same(fs.filter(f=>f.data.name!=="set_session_title").map(f=>f.data.name).sort(),[...names].sort()))throw Error("Existing tools differ "+name);
if(fs.some(f=>f.data.name==="set_session_title"&&f.id!==target?.id))throw Error("Unexpected title attachment "+name);
if(c?.functions!=null&&!same([...c.functions].sort(),[...a.functions].sort()))throw Error("Different WebRTC function override; no mutation "+name);
if(c?.functions!=null&&!target)throw Error("Explicit WebRTC tool override requires separate review "+name);
if(c?.functions!=null&&target&&!c.functions.includes(target.id))throw Error("Explicit WebRTC title override requires separate review "+name);
baseline.push({name,id,a,c});console.log("TITLE_PREFLIGHT "+JSON.stringify({name,existing:a.functions.length,channelInherits:c?.functions==null}));}
if(!target){try{await request("/public/functions","POST",{data:{name:"set_session_title",description:def.description,parameters:def.parameters},flow:"explicit",url,headers,receiveMessages:false,prompt:def.prompt});}catch(e){console.log("TITLE_CREATE_RESPONSE "+(e instanceof Error?e.message:"unknown"));}
matches=(await list()).filter(f=>f.data?.name==="set_session_title");if(matches.length!==1)throw Error("Unresolved create; no duplicate POST retry");target=title(await fn(matches[0].id));}
console.log("TITLE_REGISTERED "+JSON.stringify({id:target.id,flow:target.flow,callbackMatches:true}));
for(const {name,id,a,c} of baseline){const now=await agent(id);if(!same(now.functions,a.functions))throw Error("Concurrent attachment change "+name);
const wanted=[...a.functions];if(!wanted.includes(target.id)){wanted.push(target.id);await request("/public/agents/"+encodeURIComponent(id),"PATCH",{functions:wanted});}
const updated=await agent(id),afterChannel=await channel(id);
if(!same([...updated.functions].sort(),[...wanted].sort())||!same(afterChannel?.functions,c?.functions))throw Error("Attachment readback mismatch "+name);
for(const k of ["companionId","name","mode","language","voiceId","useWebSearch","providerSettings","knowledgeBaseId","faqCollections","tags","disableIdleTimeout"]){if(!same(updated[k],a[k]))throw Error("Unexpected agent change "+name+" "+k);}
console.log("TITLE_AGENT_VERIFIED "+JSON.stringify({name,id,functions:updated.functions.length,originalToolsPreserved:true,otherSettingsPreserved:true,webRtcEffective:afterChannel?.functions==null||afterChannel.functions.includes(target.id)}));}
console.log("TITLE_REGISTRATION_COMPLETE "+JSON.stringify({id:target.id,agents:baseline.length,publicLiveMutation:false,databaseMutation:false,noConnectionsCreated:true}));
