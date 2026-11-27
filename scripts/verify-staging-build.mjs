// Pre-deploy read-only checks, using the deployment's existing injected credentials.
import {neon} from "@neondatabase/serverless";
import {spawnSync} from "node:child_process";
import {sessionSchema,verifiedSettlement,sessionValidationFields} from "../src/integrations/napster/contracts.ts";
const e=process.env;
if(e.VERCEL_ENV!=="preview"||e.VERCEL_GIT_COMMIT_REF!=="live-hardening"||e.BALDBOSS_LIVE_STAGING!=="1")process.exit(0);
if(e.VERCEL_GIT_REPO_OWNER!=="boskitdev"||e.VERCEL_GIT_REPO_SLUG!=="baldboss"||e.VERCEL_BRANCH_URL!=="baldboss-git-live-hardening-boskit.vercel.app"||e.BALDBOSS_PREVIEW_ISOLATED!=="1"||e.BALDBOSS_DEADLINE_URL!=="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/deadline")throw Error("Invalid staging metadata");
const db=new URL(e.DATABASE_URL??"");if(!["ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech","ep-long-truth-bb53huab.c-15.us-east-1.aws.neon.tech"].includes(db.hostname))throw Error("Unexpected database");
const sql=neon(e.DATABASE_URL);
const [g]=await sql`SELECT live_enabled,reserve_reserved_microusd,usage_policy->>'controlledTestEnabled' AS controlled,usage_policy->'stagingHandoff'->>'productionBudgetLocked' AS locked,(SELECT count(*)::int FROM sessions WHERE budget_pool='reserve' AND reconciled_at IS NULL) AS unresolved FROM app_config WHERE id='global'`;
if(!g||g.live_enabled||g.controlled==="true"||g.locked!=="true")throw Error("Staging must be disabled, handed off and settled before build tests");
const recovery=g.unresolved>0;
if(!recovery&&String(g.reserve_reserved_microusd)!=="0")throw Error("Unexpected reservation");
if(recovery&&g.unresolved!==1)throw Error("Only a single known recovery session allowed");
const required=["NAPSTER_API","QSTASH_TOKEN","QSTASH_CURRENT_SIGNING_KEY","QSTASH_NEXT_SIGNING_KEY","BALDBOSS_TOOL_CALLBACK_SECRET","BALDBOSS_CALLBACK_AUTOMATION_SECRET","BALDBOSS_TEST_CLERK_IDS","ADMIN_USER_IDS"];
if(required.some(k=>!e[k]))throw Error("Required staging credentials absent");
const activeUsers=await sql`SELECT clerk_user_id FROM users WHERE status='active'`;
const approved=(e.BALDBOSS_TEST_CLERK_IDS??"").split(",").map(x=>x.trim()).filter(Boolean);
const approvedActiveIdentity=activeUsers.some(u=>approved.includes(u.clerk_user_id));
if(!approvedActiveIdentity)throw Error("No active staging user matches the explicit test allowlist");
if(!/^baldboss-[a-z0-9]+-boskit\.vercel\.app$/.test(e.VERCEL_URL??"")||e.BALDBOSS_RUN_DB_TESTS==="1")throw Error("Invalid staging deployment identity");
console.log("BALDBOSS_ACTIVATION_CONFIG "+JSON.stringify({approvedActiveIdentity,toolSecretFormat:e.BALDBOSS_TOOL_CALLBACK_SECRET.length>=32&&e.BALDBOSS_TOOL_CALLBACK_SECRET.length<=512}));
console.log("BALDBOSS_STAGE_PREFLIGHT "+JSON.stringify({isolatedDatabase:true,exclusiveBudgetHandoff:true,credentialsPresent:true,admissionDisabled:true}));
const api=async(path)=>{const response=await fetch("https://napster-api.napster.com"+path,{headers:{"X-Api-Key":e.NAPSTER_API,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error("Provider preflight HTTP "+response.status);return response.json();};
if(recovery){
 const rows=await sql`SELECT id,provider_connection_id,status FROM sessions WHERE budget_pool='reserve' AND reconciled_at IS NULL`;
 const s=rows[0];if(rows.length!==1||s.status!=="ending"||!s.provider_connection_id||!/^[a-zA-Z0-9_-]{1,200}$/.test(s.provider_connection_id))throw Error("Unsafe recovery state");
 const x=await api("/public/sessions/"+encodeURIComponent(s.provider_connection_id));
 const parsed=sessionSchema.safeParse(x);const evidence=parsed.success?verifiedSettlement(parsed.data,s.provider_connection_id,s.id):null;
 console.log("BALDBOSS_RECOVERY_PARSER "+JSON.stringify({valid:parsed.success,verifiedSettlement:!!evidence,invalidFields:sessionValidationFields(x),historyStatus:parsed.success?(parsed.data.historyIssue??(parsed.data.conversation?"parsed":"absent")):"unparsed",conversationType:x.conversation===null?"null":typeof x.conversation,startedAtInteger:Number.isInteger(x.startedAt),closedAtInteger:Number.isInteger(x.closedAt),cost:evidence?.cost??null}));
 if(!evidence)throw Error("Actual provider response failed settlement validation; do not replace runtime");
}

let inventory=0;let cleared=false;const inventoryIds=new Set();
for(let page=0;page<20;page++){const result=await api("/public/sessions?pageSize=100&pageIndex="+page);if(!Array.isArray(result.items)||result.items.some(s=>!["closed","failed"].includes(s.status)))throw Error("Provider inventory contains unresolved session");for(const raw of result.items){const parsed=sessionSchema.safeParse(raw);if(!parsed.success||inventoryIds.has(parsed.data.id))throw Error("Provider inventory schema or identity mismatch");inventoryIds.add(parsed.data.id);}inventory+=result.items.length;if(result.items.length<100){if(result.totalCount!==undefined&&inventory!==result.totalCount)throw Error("Provider inventory incomplete");cleared=true;break;}}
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
const [ledgerRow]=await sql`SELECT usage_policy->'schedulerAccounting' AS scheduler FROM app_config WHERE id='global'`;
for(const allocation of Object.values(ledgerRow?.scheduler?.allocations??{})){
 for(const op of Object.values(allocation.operations??{})){
  if(!allocation.closed||op.job.deadline>=Math.floor(Date.now()/1000))continue;
  const label="bb-"+op.job.generation+(op.job.tickAt===undefined?"-absolute":"-tick-"+op.job.tickAt);
  const filter=op.messageId?"messageId="+encodeURIComponent(op.messageId):"label="+encodeURIComponent(label);
  try{const response=await fetch(q.origin+"/v2/logs?"+filter,{headers:{Authorization:"Bearer "+e.QSTASH_TOKEN},redirect:"error",signal:AbortSignal.timeout(10000)});const data=response.ok?await response.json():{};const logs=data.logs??data.events??[];console.log("BALDBOSS_HISTORIC_JOB "+JSON.stringify({sessionId:op.job.sessionId,kind:op.job.tickAt===undefined?"absolute":"stage",status:response.status,states:[...new Set(logs.map(x=>x.state))],paginated:!!data.cursor}));}catch{console.log("BALDBOSS_HISTORIC_JOB_UNAVAILABLE");}
 }
}
for(const [cmd,args] of [["npm",["test","--","--no-file-parallelism"]],["npm",["run","db:verify"]]]){
 const result=spawnSync(cmd,args,{stdio:"inherit",env:{...e,BALDBOSS_RUN_DB_TESTS:recovery?"0":"1"}});
 if(result.status!==0)throw Error("Staging regression failed");
}
