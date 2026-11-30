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
 for(const [cmd,args] of [["npm",["test","--","--no-file-parallelism"]],["npm",["run","db:verify"]]]){
  const result=spawnSync(cmd,args,{stdio:"inherit",env:{...e,BALDBOSS_RUN_DB_TESTS:"1",BALDBOSS_LIVE_STAGING:"0"}});
  if(result.status!==0)throw Error("Isolated DB regression failed");
 }
 const browser=spawnSync(process.execPath,["scripts/verify-meeting-browser.mjs"],{stdio:"inherit",env:{PATH:e.PATH,HOME:e.HOME,TMPDIR:e.TMPDIR??"/tmp"},timeout:180000});
 if(browser.status!==0)throw Error("Shared workspace browser verification failed");
 const catalogBrowser=spawnSync(process.execPath,["scripts/verify-catalog-browser.mjs"],{stdio:"inherit",env:{PATH:e.PATH,HOME:e.HOME,TMPDIR:e.TMPDIR??"/tmp"},timeout:120000});if(catalogBrowser.status!==0)throw Error("Catalog browser verification failed");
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
let [g]=await sql`SELECT live_enabled,reserve_reserved_microusd,usage_policy->>'controlledTestEnabled' AS controlled,usage_policy->'stagingHandoff'->>'productionBudgetLocked' AS locked,(SELECT count(*)::int FROM sessions WHERE budget_pool='reserve' AND reconciled_at IS NULL) AS unresolved FROM app_config WHERE id='global'`;
if(g&&!g.live_enabled&&g.controlled==="true"&&g.locked==="true"&&g.unresolved===0&&String(g.reserve_reserved_microusd)==="0"){
 const pause=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/sync-nico-configuration.ts","--pause-for-revision-22"],{stdio:"inherit",env:e,timeout:120000});if(pause.status!==0)throw Error("Audited quiescent maintenance pause failed");
 [g]=await sql`SELECT live_enabled,reserve_reserved_microusd,usage_policy->>'controlledTestEnabled' AS controlled,usage_policy->'stagingHandoff'->>'productionBudgetLocked' AS locked,(SELECT count(*)::int FROM sessions WHERE budget_pool='reserve' AND reconciled_at IS NULL) AS unresolved FROM app_config WHERE id='global'`;
}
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
if(recovery)throw Error("Active staging must remain fully settled for voice runtime verification");
const [known]=await sql`SELECT id,provider_connection_id,provider_closed_at,reconciled_at,charged_cost_microusd,context_state->>'historyStatus' AS history_status FROM sessions WHERE id='b6d8bbea-e860-4a80-91f6-82102efe2f8d'`;
if(!known||!known.reconciled_at||!known.provider_closed_at||known.provider_connection_id!=="971bb906-5b5d-4330-94df-196a9a448d5a"||String(known.charged_cost_microusd)!=="58300")throw Error("Prior settled session evidence missing");
const raw=await api("/public/sessions/"+encodeURIComponent(known.provider_connection_id)),parsed=sessionSchema.safeParse(raw);
const evidence=parsed.success?verifiedSettlement(parsed.data,known.provider_connection_id,known.id):null;
if(!evidence||Math.ceil(evidence.cost*1000000)!==58300)throw Error("Previous finalized billing evidence changed");
const safeKey=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)?x:null;
const keys=x=>x&&typeof x==="object"&&!Array.isArray(x)?Object.keys(x).map(safeKey).filter(Boolean).slice(0,40):[];
const shape=x=>({keys:keys(x),type:safeKey(x?.type),role:safeKey(x?.role??x?.message?.role),messageKeys:keys(x?.message),toolKeys:keys(x?.toolCall??x?.tool),timestampType:typeof x?.timestamp,timestampMagnitude:typeof x?.timestamp==="number"?(x.timestamp>=1e12?"epoch-ms-range":x.timestamp>=1e9?"epoch-seconds-range":"other"):null,textType:typeof (x?.message?.text??x?.text),textNonempty:typeof (x?.message?.text??x?.text)==="string"&&!!(x.message?.text??x.text).trim(),hasId:!!(x?.id??x?.itemId??x?.item_id)});
const legacy=Array.isArray(raw.conversation?.items)?raw.conversation.items:[];
console.log("BALDBOSS_CLOSED_HISTORY_ENVELOPE "+JSON.stringify({closed:true,cost:evidence.cost,closeReason:safeKey(raw.closeReason),conversationKeys:keys(raw.conversation),legacyCount:legacy.length,legacyShapes:legacy.slice(0,20).map(shape),parsedLegacy:!!parsed.data.conversation}));
let items=[],total,complete=false;
for(let pageIndex=0;pageIndex<20;pageIndex++){
 const page=historyPageSchema.parse(await api("/public/sessions/"+encodeURIComponent(known.provider_connection_id)+"/items?pageIndex="+pageIndex+"&pageSize=100"));
 if(page.pageIndex!==undefined&&page.pageIndex!==pageIndex)throw Error("History page mismatch");
 const count=page.filteredCount??page.totalCount;if(count!==undefined){if(total!==undefined&&total!==count)throw Error("History count changed");total=count;}
 items.push(...page.items);if(total!==undefined&&items.length>total)throw Error("History count mismatch");
 if(total!==undefined&&items.length===total||page.items.length<(page.pageSize??100)){if(total!==undefined&&items.length!==total)throw Error("Incomplete history");complete=true;break;}
}
if(!complete)throw Error("History pages incomplete");
const normalized=normalizeHistoryItems(items);
const tools=items.filter(x=>/tool|function/i.test(x?.type??"")).map(x=>{const t=x.toolCall??x.tool??x.functionCall??x;return {type:safeKey(x.type),name:safeKey(t.name??t.toolName??t.functionName),status:safeKey(t.status??x.status),argumentKeys:keys(t.arguments??t.input),latencyMs:typeof t.latencyMs==="number"?t.latencyMs:typeof t.durationMs==="number"?t.durationMs:null,keys:keys(t)};});
const user=normalized.items.filter(x=>x.role==="user"),firstUser=user[0]?.timestamp;
console.log("BALDBOSS_CLOSED_ITEMS "+JSON.stringify({total:items.length,userTurns:user.length,agentTurns:normalized.items.filter(x=>x.role==="agent").length,agentAfterUser:firstUser===undefined?null:normalized.items.filter(x=>x.role==="agent"&&x.timestamp>firstUser).length,invalidMessages:normalized.invalidMessages,unsupported:normalized.unsupported,toolEvents:normalized.toolEvents,chronology:normalized.items.slice(0,30).map(x=>({role:x.role,offsetSeconds:x.timestamp-(evidence.startedAt??x.timestamp),hasId:!!x.providerItemId})),shapes:items.slice(0,20).map(shape),tools:tools.slice(0,20)}));

const [acceptance]=await sql`SELECT id,provider_connection_id,charged_cost_microusd FROM sessions WHERE id='a105b9de-f766-4529-a215-05e4ce2720c0' AND reconciled_at IS NOT NULL`;
if(acceptance){const a=await api("/public/sessions/"+encodeURIComponent(acceptance.provider_connection_id));const parsedAcceptance=sessionSchema.safeParse(a);const settled=parsedAcceptance.success?verifiedSettlement(parsedAcceptance.data,acceptance.provider_connection_id,acceptance.id):null;if(!settled||Math.ceil(settled.cost*1000000)!==Number(acceptance.charged_cost_microusd))throw Error("Acceptance settlement mismatch");const page=historyPageSchema.parse(await api("/public/sessions/"+encodeURIComponent(acceptance.provider_connection_id)+"/items?pageIndex=0&pageSize=100"));console.log("BALDBOSS_ACCEPTANCE_METADATA "+JSON.stringify({mode:safeKey(a.mode??a.agent?.mode),provider:safeKey(a.provider),architecture:safeKey(a.architecture??a.providerArchitecture),providerConfigKeys:keys(a.providerConfig),agentKeys:keys(a.agent),agentProvider:safeKey(a.agent?.provider),agentArchitecture:safeKey(a.agent?.architecture),keys:keys(a),cost:settled.cost,total:page.items.length}));for(const [index,x] of page.items.slice(0,100).entries())console.log("BALDBOSS_ACCEPTANCE_ITEM "+JSON.stringify({index,...shape(x),interrupted:x.interrupted??x.message?.interrupted??null,reason:safeKey(x.interruptionReason??x.message?.interruptionReason??x.reason??x.message?.reason),offset:typeof x.timestamp==="number"?(x.timestamp>=1e12?x.timestamp/1000:x.timestamp)-(settled.startedAt??0):null}));}
const [brianSession]=await sql`SELECT id,provider_connection_id,charged_cost_microusd FROM sessions WHERE id='b12fcd94-b069-4c5d-ae07-b2533663947e' AND reconciled_at IS NOT NULL`;
if(brianSession){const detail=await api("/public/sessions/"+encodeURIComponent(brianSession.provider_connection_id));const parsedBrian=sessionSchema.safeParse(detail);const settled=parsedBrian.success?verifiedSettlement(parsedBrian.data,brianSession.provider_connection_id,brianSession.id):null;if(!settled||Math.ceil(settled.cost*1000000)!==Number(brianSession.charged_cost_microusd))throw Error("Brian settlement mismatch");const page=historyPageSchema.parse(await api("/public/sessions/"+encodeURIComponent(brianSession.provider_connection_id)+"/items?pageIndex=0&pageSize=100"));console.log("BALDBOSS_BRIAN_PROVIDER "+JSON.stringify({architecture:safeKey(detail.architecture??detail.providerArchitecture??detail.agent?.architecture),provider:safeKey(detail.provider??detail.agent?.provider),keys:keys(detail),providerConfigKeys:keys(detail.providerConfig),items:page.items.length,toolEvents:normalizeHistoryItems(page.items).toolEvents}));}
const [captureFailure]=await sql`SELECT id,provider_connection_id,charged_cost_microusd FROM sessions WHERE id='b7261da9-d67b-4680-b20e-15e20c4abae2' AND reconciled_at IS NOT NULL`;
if(captureFailure){const detail=await api("/public/sessions/"+encodeURIComponent(captureFailure.provider_connection_id));const parsed=sessionSchema.safeParse(detail);const settled=parsed.success?verifiedSettlement(parsed.data,captureFailure.provider_connection_id,captureFailure.id):null;if(!settled||Math.ceil(settled.cost*1000000)!==Number(captureFailure.charged_cost_microusd))throw Error("Capture failure settlement mismatch");const page=historyPageSchema.parse(await api("/public/sessions/"+encodeURIComponent(captureFailure.provider_connection_id)+"/items?pageIndex=0&pageSize=100"));const hist=normalizeHistoryItems(page.items);console.log("BALDBOSS_CAPTURE_FAILURE_READBACK "+JSON.stringify({closeReason:safeKey(detail.closeReason),startedAt:settled.startedAt,closedAt:settled.closedAt,cost:settled.cost,toolEvents:hist.toolEvents,controlEvents:hist.controlEvents,items:page.items.length,types:page.items.map(x=>({type:safeKey(x.type),role:safeKey(x.message?.role??x.role),timestamp:x.timestamp,reason:safeKey(x.reason??x.message?.reason),interrupted:x.message?.interrupted??x.interrupted??null})).slice(0,30)}));}
let inventory=0;let cleared=false;const inventoryIds=new Set();
for(let page=0;page<20;page++){const result=await api("/public/sessions?pageSize=100&pageIndex="+page);if(!Array.isArray(result.items)||result.items.some(s=>!["closed","failed"].includes(s.status)))throw Error("Provider inventory contains unresolved session");for(const raw of result.items){const parsed=sessionSchema.safeParse(raw);if(!parsed.success||inventoryIds.has(parsed.data.id))throw Error("Provider inventory schema or identity mismatch");inventoryIds.add(parsed.data.id);}inventory+=result.items.length;if(result.items.length<100){if(result.totalCount!==undefined&&inventory!==result.totalCount)throw Error("Provider inventory incomplete");cleared=true;break;}}
if(!cleared)throw Error("Provider inventory incomplete");
const agent=await api("/public/agents/6a571641-715a-4233-a916-fa49ecc9de0b");
if(agent.id!=="6a571641-715a-4233-a916-fa49ecc9de0b"||agent.functions?.length!==11||new Set(agent.functions).size!==11)throw Error("Provider attachment mismatch");
const functions=await Promise.all(agent.functions.map(id=>api("/public/functions/"+encodeURIComponent(id))));
const channelResult=await fetch("https://napster-api.napster.com/public/agents/"+encodeURIComponent(agent.id)+"/channels/webrtc",{headers:{"X-Api-Key":e.NAPSTER_API,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});
const channel=channelResult.ok?await channelResult.json():null;
if(!channelResult.ok&&channelResult.status!==404)throw Error("WebRTC configuration read failed");
const latestSession=await sql`SELECT provider_connection_id FROM sessions WHERE id='afff0dc6-75f0-4c3c-9c98-96ee70144fad'`;
const historical=latestSession[0]?.provider_connection_id?await api("/public/sessions/"+encodeURIComponent(latestSession[0].provider_connection_id)):null;
const modelFields=x=>Object.fromEntries(["architecture","providerArchitecture","provider","model","modelName","languageModel","speechRecognitionModel","transcriptionModel","sttModel","llmModel"].filter(k=>typeof x?.[k]==="string"&&/^[A-Za-z0-9_.:/ -]{1,100}$/.test(x[k])).map(k=>[k,x[k]]));
console.log("BALDBOSS_PROVIDER_CAPABILITY_READBACK "+JSON.stringify({agentKeys:keys(agent),settingsKeys:keys(agent.providerSettings),agentModelFields:modelFields(agent),settingsModelFields:modelFields(agent.providerSettings),sessionModelFields:modelFields(historical),sessionProviderConfigKeys:keys(historical?.providerConfig),sessionProviderModelFields:modelFields(historical?.providerConfig),sessionAgentModelFields:modelFields(historical?.agent),sessionKeys:keys(historical),sessionAgentKeys:keys(historical?.agent),channelStatus:channelResult.status,channelKeys:keys(channel),channelModelFields:modelFields(channel),channelInstructionsOverride:channel?.providerSettings?.instructions!=null,channelFunctionsOverride:channel?.functions!=null,channelSearchOverride:channel?.useWebSearch??null,agentSearch:agent.useWebSearch,agentTurnDetection:agent.providerSettings?.turnDetection,channelTurnDetection:channel?.providerSettings?.turnDetection??null,agentTemperature:agent.providerSettings?.temperature??null,agentNoiseReduction:agent.providerSettings?.noiseReduction??null,channelInitialSpeechOverride:channel?.initialSpeech!=null,toolPromptBytes:functions.reduce((n,f)=>n+Buffer.byteLength(f.prompt??""),0),toolDescriptionBytes:functions.reduce((n,f)=>n+Buffer.byteLength(f.data?.description??""),0),providerVisibleToolCount:agent.functions.length}));
if(functions.some(f=>f.flow!=="explicit"||!f.headers?.["x-baldboss-tool-secret"]||!f.headers?.["x-vercel-protection-bypass"]))throw Error("Provider callback configuration mismatch");
console.log("BALDBOSS_STAGE_PROVIDER "+JSON.stringify({inventory,open:0,attached:functions.length,stagingRouted:functions.filter(f=>f.url==="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/provider-tool").length}));
// Explicit one-session historical maintenance authorized by owner; no fixture writes or financial changes.
if(["invalid_history","not_available"].includes(known.history_status)){const importResult=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/recover-known-smoke-history.ts"],{stdio:"inherit",env:e,timeout:65000});if(importResult.status!==0)throw Error("Historical transcript import failed");}

const maintained=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/maintain-meeting-runtime.ts"],{stdio:"inherit",env:e,timeout:120000});
if(maintained.status!==0)throw Error("Runtime configuration maintenance failed");
const brian=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/provision-brian-dole.ts"],{stdio:"inherit",env:e,timeout:180000});if(brian.status!==0)throw Error("Brian provisioning incomplete");
const lineup=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/refresh-launch-catalog.ts"],{stdio:"inherit",env:e,timeout:180000});if(lineup.status!==0)throw Error("Catalog asset verification incomplete");
const meetingBrowser=spawnSync(process.execPath,["scripts/verify-meeting-browser.mjs"],{stdio:"inherit",env:{PATH:e.PATH,HOME:e.HOME,TMPDIR:e.TMPDIR??"/tmp"},timeout:180000});if(meetingBrowser.status!==0)throw Error("Meeting browser verification failed");
const catalogBrowser=spawnSync(process.execPath,["scripts/verify-catalog-browser.mjs","--real"],{stdio:"inherit",env:{PATH:e.PATH,HOME:e.HOME,TMPDIR:e.TMPDIR??"/tmp"},timeout:120000});if(catalogBrowser.status!==0)throw Error("Real catalog browser verification failed");

const q=new URL(e.QSTASH_URL??"https://qstash.upstash.io");if(q.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(q.hostname)||q.username||q.password||q.port||q.search||q.hash||q.pathname!=="/")throw Error("Invalid scheduler origin");
const qr=await fetch(q.origin+"/v2/schedules",{headers:{Authorization:"Bearer "+e.QSTASH_TOKEN},redirect:"error",signal:AbortSignal.timeout(10000)});
if(!qr.ok)throw Error("Scheduler preflight HTTP "+qr.status);
console.log("BALDBOSS_STAGE_QSTASH "+JSON.stringify({authStatus:qr.status,quotaMeterVerified:false,region:q.hostname}));
const probeNow=Math.floor(Date.now()/1000),probeBody=JSON.stringify({sessionId:known.id,generation:"e4d5d2c4-5c85-47a9-b508-694bb5c9dce1",deadline:probeNow-1});
const probeHeader=Buffer.from(JSON.stringify({alg:"HS256"})).toString("base64url"),probeClaims=Buffer.from(JSON.stringify({iss:"Upstash",sub:e.BALDBOSS_DEADLINE_URL,iat:probeNow,nbf:probeNow-1,exp:probeNow+60,body:createHash("sha256").update(probeBody).digest("base64url")})).toString("base64url");
const probeSig=probeHeader+"."+probeClaims+"."+createHmac("sha256",e.QSTASH_CURRENT_SIGNING_KEY).update(probeHeader+"."+probeClaims).digest("base64url");
try{const response=await fetch(e.BALDBOSS_DEADLINE_URL,{method:"POST",headers:{"Content-Type":"application/json","Upstash-Signature":probeSig,"x-vercel-protection-bypass":e.BALDBOSS_CALLBACK_AUTOMATION_SECRET},body:probeBody,redirect:"error",signal:AbortSignal.timeout(18000)});console.log("BALDBOSS_SETTLED_DEADLINE_PROBE "+JSON.stringify({httpStatus:response.status,ok:response.ok,settledNoop:true,published:false}));}catch{console.log("BALDBOSS_SETTLED_DEADLINE_PROBE "+JSON.stringify({ok:false,published:false}));}

const [ledgerRow]=await sql`SELECT usage_policy->'schedulerAccounting' AS scheduler FROM app_config WHERE id='global'`;
for(const allocation of Object.values(ledgerRow?.scheduler?.allocations??{})){
 for(const op of Object.values(allocation.operations??{})){
  if(!allocation.closed||op.job.deadline>=Math.floor(Date.now()/1000))continue;
  const label="bb-"+op.job.generation+(op.job.tickAt===undefined?"-absolute":"-tick-"+op.job.tickAt);
  const filter=op.messageId?"messageId="+encodeURIComponent(op.messageId):"label="+encodeURIComponent(label);
  try{const response=await fetch(q.origin+"/v2/logs?"+filter,{headers:{Authorization:"Bearer "+e.QSTASH_TOKEN},redirect:"error",signal:AbortSignal.timeout(10000)});const data=response.ok?await response.json():{};const logs=data.logs??data.events??[];console.log("BALDBOSS_HISTORIC_JOB "+JSON.stringify({sessionId:op.job.sessionId,kind:op.job.tickAt===undefined?"absolute":"stage",status:response.status,messageId:op.messageId,states:[...new Set(logs.map(x=>x.state))],events:logs.slice(0,30).map(x=>({messageId:safeKey(x.messageId)??(typeof x.messageId==="string"&&/^msg_[A-Za-z0-9_-]{1,180}$/.test(x.messageId)?x.messageId:null),state:safeKey(x.state),time:typeof x.time==="number"?x.time:typeof x.timestamp==="number"?x.timestamp:null,responseStatus:typeof x.responseStatus==="number"?x.responseStatus:null})),paginated:!!(data.cursor||data.nextCursor)}));}catch{console.log("BALDBOSS_HISTORIC_JOB_UNAVAILABLE");}
 }
}
for(const [cmd,args] of [["npm",["test","--","--no-file-parallelism"]],["npm",["run","db:verify"]]]){
 const result=spawnSync(cmd,args,{stdio:"inherit",env:{...e,BALDBOSS_RUN_DB_TESTS:"0"}});
 if(result.status!==0)throw Error("Staging regression failed");
}

const behavior=spawnSync(process.execPath,["--conditions=react-server","--import","tsx","scripts/sync-nico-configuration.ts"],{stdio:"inherit",env:e,timeout:180000});if(behavior.status!==0)throw Error("Voice behavior maintenance incomplete");
