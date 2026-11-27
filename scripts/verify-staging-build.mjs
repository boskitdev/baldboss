// Pre-deploy read-only checks, using the deployment's existing injected credentials.
import {randomUUID} from "node:crypto";
import {neon} from "@neondatabase/serverless";
import {spawnSync} from "node:child_process";
const e=process.env;
if(e.VERCEL_ENV!=="preview"||e.VERCEL_GIT_COMMIT_REF!=="live-hardening"||e.BALDBOSS_LIVE_STAGING!=="1")process.exit(0);
if(e.VERCEL_GIT_REPO_OWNER!=="boskitdev"||e.VERCEL_GIT_REPO_SLUG!=="baldboss"||e.VERCEL_BRANCH_URL!=="baldboss-git-live-hardening-boskit.vercel.app"||e.BALDBOSS_PREVIEW_ISOLATED!=="1"||e.BALDBOSS_DEADLINE_URL!=="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/deadline")throw Error("Invalid staging metadata");
const db=new URL(e.DATABASE_URL??"");if(!["ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech","ep-long-truth-bb53huab.c-15.us-east-1.aws.neon.tech"].includes(db.hostname))throw Error("Unexpected database");
const sql=neon(e.DATABASE_URL);
const [g]=await sql`SELECT live_enabled,reserve_reserved_microusd,usage_policy->>'controlledTestEnabled' AS controlled,usage_policy->'stagingHandoff'->>'productionBudgetLocked' AS locked,(SELECT count(*)::int FROM sessions WHERE budget_pool='reserve' AND reconciled_at IS NULL) AS unresolved FROM app_config WHERE id='global'`;
if(!g||g.live_enabled||g.controlled==="true"||g.locked!=="true"||g.unresolved!==0||String(g.reserve_reserved_microusd)!=="0")throw Error("Staging must be disabled, handed off and settled before build tests");
const required=["NAPSTER_API","QSTASH_TOKEN","QSTASH_CURRENT_SIGNING_KEY","QSTASH_NEXT_SIGNING_KEY","BALDBOSS_TOOL_CALLBACK_SECRET","BALDBOSS_CALLBACK_AUTOMATION_SECRET","BALDBOSS_TEST_CLERK_IDS","ADMIN_USER_IDS"];
if(required.some(k=>!e[k]))throw Error("Required staging credentials absent");
const admins=await sql`SELECT clerk_user_id FROM users WHERE role='admin' AND status='active'`;
const approved=(e.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(x=>x.trim()).filter(Boolean);
console.log("BALDBOSS_ACTIVATION_CONFIG "+JSON.stringify({approvedActiveAdmin:admins.some(u=>approved.includes(u.clerk_user_id)),legacyBypassLengthCheck:e.BALDBOSS_CALLBACK_AUTOMATION_SECRET.length===32,toolSecretFormat:e.BALDBOSS_TOOL_CALLBACK_SECRET.length>=32&&e.BALDBOSS_TOOL_CALLBACK_SECRET.length<=512,fixtureFlagAbsent:e.BALDBOSS_RUN_DB_TESTS!=="1",deploymentHostFormat:/^baldboss-[a-z0-9]+-boskit\.vercel\.app$/.test(e.VERCEL_URL??"")}));
 // Probe previous immutable staging runtime, not the candidate under construction. No sessions or publishes.
 const priorOrigin="https://baldboss-git-live-hardening-boskit.vercel.app";
 const payload=JSON.stringify({item_id:"staging-preflight",call_id:"staging-preflight",name:"get_session_state",arguments:{},metadata:{tags:{baldbossSession:randomUUID()}}});
 const probe=async(path,body,headers)=>{try{const r=await fetch(priorOrigin+path,{method:"POST",body,headers:{"Content-Type":"application/json","x-vercel-protection-bypass":e.BALDBOSS_CALLBACK_AUTOMATION_SECRET,...headers},redirect:"manual",signal:AbortSignal.timeout(10000)});return r.status;}catch{return 0;}};
 const statuses=await Promise.all([probe("/api/internal/provider-tool",payload,{"x-baldboss-tool-secret":"invalid"}),probe("/api/internal/provider-tool",payload,{"x-baldboss-tool-secret":e.BALDBOSS_TOOL_CALLBACK_SECRET}),probe("/api/internal/deadline","{}",{"Upstash-Signature":"invalid"})]);
 console.log("BALDBOSS_PREVIOUS_CALLBACK_PROBE "+JSON.stringify({statuses,expected:[401,409,401]}));
console.log("BALDBOSS_STAGE_PREFLIGHT "+JSON.stringify({isolatedDatabase:true,exclusiveBudgetHandoff:true,credentialsPresent:true,admissionDisabled:true}));
const api=async(path)=>{const response=await fetch("https://napster-api.napster.com"+path,{headers:{"X-Api-Key":e.NAPSTER_API,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error("Provider preflight HTTP "+response.status);return response.json();};
let inventory=0;let cleared=false;
for(let page=0;page<20;page++){const result=await api("/public/sessions?pageSize=100&pageIndex="+page);if(!Array.isArray(result.items)||result.items.some(s=>!["closed","failed"].includes(s.status)))throw Error("Provider inventory contains unresolved session");inventory+=result.items.length;if(result.items.length<100){if(result.totalCount!==undefined&&inventory!==result.totalCount)throw Error("Provider inventory incomplete");cleared=true;break;}}
if(!cleared)throw Error("Provider inventory incomplete");
const agent=await api("/public/agents/6a571641-715a-4233-a916-fa49ecc9de0b");
if(agent.id!=="6a571641-715a-4233-a916-fa49ecc9de0b"||agent.functions?.length!==11||new Set(agent.functions).size!==11)throw Error("Provider attachment mismatch");
const functions=await Promise.all(agent.functions.map(id=>api("/public/functions/"+encodeURIComponent(id))));
if(functions.some(f=>f.flow!=="explicit"||!f.headers?.["x-baldboss-tool-secret"]||!f.headers?.["x-vercel-protection-bypass"]))throw Error("Provider callback configuration mismatch");
console.log("BALDBOSS_STAGE_PROVIDER "+JSON.stringify({inventory,open:0,attached:functions.length,stagingRouted:functions.filter(f=>f.url==="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/provider-tool").length}));
const q=new URL(e.QSTASH_URL??"https://qstash.upstash.io");if(q.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(q.hostname)||q.username||q.password||q.port||q.search||q.hash||q.pathname!=="/")throw Error("Invalid scheduler origin");
const qr=await fetch(q.origin+"/v2/schedules",{headers:{Authorization:"Bearer "+e.QSTASH_TOKEN},redirect:"error",signal:AbortSignal.timeout(10000)});
if(!qr.ok)throw Error("Scheduler preflight HTTP "+qr.status);
console.log("BALDBOSS_STAGE_QSTASH "+JSON.stringify({authStatus:qr.status,quotaMeterVerified:false,region:q.hostname}));
for(const [cmd,args] of [["npm",["test","--","--no-file-parallelism"]],["npm",["run","db:verify"]]]){
 const result=spawnSync(cmd,args,{stdio:"inherit",env:{...e,BALDBOSS_RUN_DB_TESTS:"1"}});
 if(result.status!==0)throw Error("Staging regression failed");
}
