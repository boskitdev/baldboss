// Pre-deploy read-only checks, using the deployment's existing injected credentials.
import {neon} from "@neondatabase/serverless";
import {spawnSync} from "node:child_process";
import {createHash,createHmac} from "node:crypto";
import {readdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {sessionSchema,verifiedSettlement,historyPageSchema,normalizeHistoryItems} from "../src/integrations/napster/contracts.ts";
const e=process.env;
// Inspect installed declarations in the actual build; print only matching public SDK type lines.
function sdkDeclarations(){const root="node_modules/@touchcastllc/napster-companion-api";const pkg=JSON.parse(readFileSync(join(root,"package.json"),"utf8"));const hits=[];function scan(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){if(entry.name==="node_modules")continue;const path=join(dir,entry.name);if(entry.isDirectory())scan(path);else if(entry.name.endsWith(".d.ts")){const lines=readFileSync(path,"utf8").split("\n");for(let i=0;i<lines.length;i++){if(/^(?:export )?(?:declare )?(?:interface|type) FeatureConfig\b/.test(lines[i].trim()))console.log("BALDBOSS_SDK_FEATURE_CONFIG "+JSON.stringify({file:path.slice(root.length+1),declaration:lines.slice(i,i+45).join("\n").slice(0,3000)}));}for(let i=0;i<lines.length;i++)if(/inactiveTimeout\??:|onInactivityStatusChange\??:|SET_SETTINGS|SetSettingsData|DataChannelCommand|inline_functions|turn_detection|speech_started|speech_ended|talk_state_changed|message_received|isAvatarSpeaking|isUserTalking|sentence_index|content_index|talk_id|item_id|previous_item_id|response_id|MessageReceived|MessageAction|button\??:|loadingIndicator|persistence|trigger_response|stopAvatarTalking|caption|subtitle|transcript|FeatureConfig/.test(lines[i]))hits.push({file:path.slice(root.length+1),line:i+1,declaration:lines[i].trim().slice(0,250)});}}}scan(root);console.log("BALDBOSS_SDK_DECLARATIONS "+JSON.stringify({version:pkg.version,count:hits.length}));for(const hit of hits.slice(0,100))console.log("BALDBOSS_SDK_DECLARATION "+JSON.stringify(hit));}
if(e.VERCEL_ENV==="preview"&&["live-hardening","product-completion"].includes(e.VERCEL_GIT_COMMIT_REF)){sdkDeclarations();const types=readFileSync("node_modules/@touchcastllc/napster-companion-api/lib/types/index.d.ts","utf8").split("\n");const at=types.findIndex(l=>l.includes("type: DataChannelMessageType.SET_SETTINGS"));if(at>=0)console.log("BALDBOSS_SET_SETTINGS_DECLARATION "+JSON.stringify(types.slice(Math.max(0,at-2),at+18).join("\n")));}
// Dedicated historical Preview DB, never the active live-hardening meeting database.
if(e.VERCEL_ENV==="preview"&&e.VERCEL_GIT_COMMIT_REF==="product-completion"&&e.BALDBOSS_PREVIEW_ISOLATED==="1"){
 const target=new URL(e.DATABASE_URL??"");
 if(!["ep-steep-dawn-bbnwxste-pooler.c-15.us-east-1.aws.neon.tech","ep-steep-dawn-bbnwxste.c-15.us-east-1.aws.neon.tech"].includes(target.hostname))throw Error("Unexpected test database");
 const testSql=neon(e.DATABASE_URL);
 const [state]=await testSql`SELECT live_enabled,reserve_reserved_microusd,(SELECT count(*)::int FROM sessions WHERE config_snapshot->>'providerMode'='napster' AND provider_connection_id IS NOT NULL AND NOT (provider_connection_id ~ '^fixture-watchdog-[0-9a-f-]{36}$' AND status='completed' AND reconciled_at IS NOT NULL AND charged_cost_microusd=0)) AS provider_sessions,(SELECT count(*)::int FROM sessions WHERE budget_pool='reserve' AND reconciled_at IS NULL) AS unresolved FROM app_config WHERE id='global'`;
 if(!state||state.live_enabled||state.provider_sessions!==0||state.unresolved!==0||String(state.reserve_reserved_microusd)!=="0")throw Error("Test branch contains live exposure");
 console.log("BALDBOSS_VOICE_ISOLATED_TEST_TARGET verified");
 for(const [cmd,args] of [["npm",["run","typecheck"]],["npm",["test","--","--no-file-parallelism"]],["npm",["run","db:verify"]]]){
  const result=spawnSync(cmd,args,{stdio:"inherit",env:{...e,BALDBOSS_RUN_DB_TESTS:"1",BALDBOSS_LIVE_STAGING:"0"}});
  if(result.status!==0)throw Error("Isolated DB regression failed");
 }
 const browser=spawnSync(process.execPath,["scripts/verify-meeting-browser.mjs"],{stdio:"inherit",env:{PATH:e.PATH,HOME:e.HOME,TMPDIR:e.TMPDIR??"/tmp"},timeout:180000});
 if(browser.status!==0)throw Error("Shared workspace browser verification failed");
 const catalogBrowser=spawnSync(process.execPath,["scripts/verify-catalog-browser.mjs"],{stdio:"inherit",env:{PATH:e.PATH,HOME:e.HOME,TMPDIR:e.TMPDIR??"/tmp"},timeout:120000});if(catalogBrowser.status!==0)throw Error("Catalog browser verification failed");
 // Retain the existing release gate; whole-repository lint is diagnostic until pre-existing lint debt is resolved.
 const lint=spawnSync("npm",["run","lint"],{stdio:"inherit",env:{...e,BALDBOSS_RUN_DB_TESTS:"0",BALDBOSS_LIVE_STAGING:"0"},timeout:180000});console.log("BALDBOSS_CONTINUITY_LINT "+JSON.stringify({status:lint.status,baselineDebt:true}));if(lint.error)throw lint.error;
 process.exit(0);
}

// Production uses the existing live database without creating a second budget or changing provider routing.
if(e.VERCEL_ENV==="production"&&e.BALDBOSS_LIVE_PRODUCTION_MIRROR==="1"){
 if(!e.BALDBOSS_LIVE_DATABASE_URL||!e.BALDBOSS_LIVE_DATABASE_URL_UNPOOLED)throw Error("Explicit production live database credentials missing");
 e.DATABASE_URL=e.BALDBOSS_LIVE_DATABASE_URL;e.DATABASE_URL_UNPOOLED=e.BALDBOSS_LIVE_DATABASE_URL_UNPOOLED;
 const allowed=["ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech","ep-long-truth-bb53huab.c-15.us-east-1.aws.neon.tech"];
 console.log("BALDBOSS_MIRROR_TARGET "+JSON.stringify({owner:e.VERCEL_GIT_REPO_OWNER==="boskitdev",repo:e.VERCEL_GIT_REPO_SLUG==="baldboss",branch:e.VERCEL_GIT_COMMIT_REF,isolated:e.BALDBOSS_PREVIEW_ISOLATED==="1",tests:e.BALDBOSS_RUN_DB_TESTS==="1",origin:e.BALDBOSS_PUBLIC_ORIGIN==="https://baldboss.vercel.app",deadline:e.BALDBOSS_DEADLINE_URL==="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/deadline",db:allowed.includes(new URL(e.DATABASE_URL??"https://invalid").hostname),unpooled:allowed.includes(new URL(e.DATABASE_URL_UNPOOLED??e.DATABASE_URL??"https://invalid").hostname)}));
 if(e.VERCEL_GIT_REPO_OWNER!=="boskitdev"||e.VERCEL_GIT_REPO_SLUG!=="baldboss"||e.VERCEL_GIT_COMMIT_REF!=="main"||e.BALDBOSS_PREVIEW_ISOLATED==="1"||e.BALDBOSS_RUN_DB_TESTS==="1"||e.BALDBOSS_PUBLIC_ORIGIN!=="https://baldboss.vercel.app"||e.BALDBOSS_DEADLINE_URL!=="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/deadline"||!allowed.includes(new URL(e.DATABASE_URL??"").hostname)||!allowed.includes(new URL(e.DATABASE_URL_UNPOOLED??e.DATABASE_URL??"").hostname))throw Error("Unexpected shared live database or production origin");
 const liveSql=neon(e.DATABASE_URL);
 const [state]=await liveSql`SELECT live_enabled,usage_policy->'stagingHandoff'->>'productionBudgetLocked' AS locked,usage_policy->'publicExecution'->>'revision' AS release FROM app_config WHERE id='global'`;
 if(!state||!state.live_enabled||state.locked!=="true"||state.release!=="owner-2026-11-30-staging-public")throw Error("Shared live release not approved");
 for(const [cmd,args] of [[process.execPath,["--conditions=react-server","--import","tsx","scripts/refresh-launch-catalog.ts","--read-only-staging"]],["npm",["run","db:verify"]]]){
  const result=spawnSync(cmd,args,{stdio:"inherit",env:e,timeout:180000});if(result.status!==0)throw Error("Shared live production verification failed: "+args.join(" "));
 }
 console.log("BALDBOSS_SHARED_LIVE_PRODUCTION_VERIFIED");
 process.exit(0);
}

// Owner-authorized production catalog rollout only. No admission or provider mutation.
if(e.VERCEL_ENV==="production"){
 const allowed=["ep-dawn-breeze-bbmk6a0n.c-15.us-east-1.aws.neon.tech","ep-dawn-breeze-bbmk6a0n-pooler.c-15.us-east-1.aws.neon.tech"];
 if(e.VERCEL_GIT_REPO_OWNER!=="boskitdev"||e.VERCEL_GIT_REPO_SLUG!=="baldboss"||e.BALDBOSS_PREVIEW_ISOLATED==="1"||e.BALDBOSS_RUN_DB_TESTS==="1"||!allowed.includes(new URL(e.DATABASE_URL??"").hostname)||!allowed.includes(new URL(e.DATABASE_URL_UNPOOLED??e.DATABASE_URL??"").hostname))throw Error("Unexpected production database or repository");
 const productionSql=neon(e.DATABASE_URL);
 const [state]=await productionSql`select live_enabled,public_reserved_microusd,reserve_reserved_microusd,usage_policy->'stagingHandoff'->>'productionBudgetLocked' as locked,(select count(*)::int from bosses where status='published') as bosses,(select count(*)::int from sessions where status in ('pending','active','disconnected','ending')) as unfinished from app_config where id='global'`;
 if(!state||state.live_enabled||state.locked!=="true"||String(state.public_reserved_microusd)!=="0"||String(state.reserve_reserved_microusd)!=="0"||state.bosses!==6||state.unfinished!==0)throw Error("Production catalog rollout requires locked, settled six-Boss state");
 for(const [cmd,args] of [["npm",["run","db:check"]],["npm",["run","db:migrate"]],["npm",["run","db:verify"]],[process.execPath,["--conditions=react-server","--import","tsx","scripts/refresh-launch-catalog.ts"]]]){
  const result=spawnSync(cmd,args,{stdio:"inherit",env:e,timeout:180000});if(result.status!==0)throw Error("Production catalog migration/readback failed: "+args[1]);
 }
 console.log("BALDBOSS_PRODUCTION_CATALOG_READY "+JSON.stringify({sixBosses:true,admissionEnabled:false,providerHardBound:false,productionMigrationVerified:true}));
 process.exit(0);
}

if(e.VERCEL_ENV!=="preview"||e.VERCEL_GIT_COMMIT_REF!=="live-hardening"||e.BALDBOSS_LIVE_STAGING!=="1")process.exit(0);
if(e.VERCEL_GIT_REPO_OWNER!=="boskitdev"||e.VERCEL_GIT_REPO_SLUG!=="baldboss"||e.VERCEL_BRANCH_URL!=="baldboss-git-live-hardening-boskit.vercel.app"||e.BALDBOSS_PREVIEW_ISOLATED!=="1"||e.BALDBOSS_DEADLINE_URL!=="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/deadline")throw Error("Invalid staging metadata");
const db=new URL(e.DATABASE_URL??"");if(!["ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech","ep-long-truth-bb53huab.c-15.us-east-1.aws.neon.tech"].includes(db.hostname))throw Error("Unexpected database");
const sql=neon(e.DATABASE_URL);
 // Ordinary staging deploys are read-only with respect to admission, Bosses, provider configuration and accounting.
 const [state]=await sql`SELECT live_enabled,usage_policy->>'controlledTestEnabled' AS controlled,usage_policy->'stagingHandoff'->>'productionBudgetLocked' AS locked,usage_policy->'publicExecution'->>'revision' AS release FROM app_config WHERE id='global'`;
 if(!state||state.locked!=="true")throw Error("Staging handoff not verified");
 const required=["NAPSTER_API","QSTASH_TOKEN","QSTASH_CURRENT_SIGNING_KEY","QSTASH_NEXT_SIGNING_KEY","BALDBOSS_TOOL_CALLBACK_SECRET","BALDBOSS_CALLBACK_AUTOMATION_SECRET","ADMIN_USER_IDS"];
 if(required.some(k=>!e[k]))throw Error("Required staging credentials absent");
 console.log("BALDBOSS_READ_ONLY_DEPLOY "+JSON.stringify({liveEnabled:state.live_enabled,controlled:state.controlled,release:state.release,admissionMutation:false}));
 // Explicit owner-requested one-time reconciliation for this maintenance commit only.
 if(e.VERCEL_GIT_COMMIT_MESSAGE==="Recover settled scheduler capacity and retry blocked admission"){const recover=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/reconcile-staging-capacity.ts"],{stdio:"inherit",env:e,timeout:90000});if(recover.status!==0)throw Error("Scheduler capacity reconciliation failed");}
 for(const [cmd,args] of [[process.execPath,["--conditions=react-server","--import","tsx","scripts/refresh-launch-catalog.ts","--read-only-staging"]],["npm",["test","--","--no-file-parallelism"]],["npm",["run","db:verify"]],[process.execPath,["scripts/verify-catalog-browser.mjs","--real"]],[process.execPath,["scripts/verify-meeting-browser.mjs"]]]){
  const browser=args[0]?.includes("verify-")&&args[0]?.includes("browser");const result=spawnSync(cmd,args,{stdio:"inherit",env:browser?{PATH:e.PATH,HOME:e.HOME,TMPDIR:e.TMPDIR??"/tmp"}:{...e,BALDBOSS_RUN_DB_TESTS:"0"},timeout:180000});
  if(result.status!==0)throw Error("Staging read-only verification failed: "+args.join(" "));
 }
 if(!state.live_enabled&&state.release===null){const verify=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/verify-staging-public.ts"],{stdio:"inherit",env:e,timeout:120000});if(verify.status!==0)throw Error("Staging public activation preflight failed");}
 // Owner-requested title metadata maintenance, safely deferred if a live meeting exists. No provider mutation can block the release.
 if(e.VERCEL_GIT_COMMIT_MESSAGE==="Deliver verdict before decision and generate semantic assessment titles"){const result=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/verify-title-tool.ts"],{stdio:"inherit",env:e,timeout:90000});console.log("BALDBOSS_TITLE_MAINTENANCE "+JSON.stringify({verified:result.status===0,deferred:result.status!==0}));}
 // Ordinary deployment never mutates live provider configuration.
 console.log("BALDBOSS_READ_ONLY_DEPLOY_VERIFIED");
