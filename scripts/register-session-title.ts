import {eq,isNull} from "drizzle-orm";
import {getDatabase} from "../src/integrations/database/client.server";
import {appConfig,bosses,sessions} from "../src/integrations/database/schema";
import {getNapsterReadClient} from "../src/integrations/napster/client.server";
import {stagingConfigurationIssue,STAGING_ORIGIN,stagingHandoffVerified} from "../src/modules/sessions/execution-policy";
import definitions from "../src/integrations/napster/tool-definitions.json";
import {toolRegistry} from "../src/integrations/napster/tool-contracts";
import {verifyClearProviderInventory} from "../src/integrations/napster/inventory";
const stable=(x:unknown):string=>JSON.stringify(x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,JSON.parse(stable(v))])):Array.isArray(x)?x.map(v=>JSON.parse(stable(v))):x??null);
async function main(){
 if(stagingConfigurationIssue()!==null)throw Error("Exact staging deployment required");
 const db=getDatabase(),api=getNapsterReadClient(),[g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||!stagingHandoffVerified(g.usagePolicy)||g.publicReservedMicrousd!==0n||g.reserveReservedMicrousd!==0n||(await db.select({id:sessions.id}).from(sessions).where(isNull(sessions.reconciledAt)).limit(1)).length)throw Error("Settled staging required");
 await verifyClearProviderInventory(api.listSessions);
 const published=await db.select().from(bosses).where(eq(bosses.status,"published"));if(!published.length)throw Error("No published Bosses");
 const agents=await Promise.all(published.map(b=>api.getAgent(b.napsterAgentId))),route=STAGING_ORIGIN+"/api/internal/provider-tool",headers={"x-baldboss-tool-secret":process.env.BALDBOSS_TOOL_CALLBACK_SECRET,"x-vercel-protection-bypass":process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET};
 if(!headers["x-baldboss-tool-secret"]||!headers["x-vercel-protection-bypass"])throw Error("Callback secrets missing");
 const expected=Object.keys(toolRegistry).filter(n=>n!=="set_session_title").sort(),def=definitions.set_session_title;
 for(const a of agents){const fns=await Promise.all((a.functions??[]).map(id=>api.getFunction(id)));if(stable(fns.filter(f=>f.data.name!=="set_session_title").map(f=>f.data.name).sort())!==stable(expected)||fns.some(f=>f.flow!=="explicit"||f.url!==route||f.headers?.["x-baldboss-tool-secret"]!==headers["x-baldboss-tool-secret"]||f.headers?.["x-vercel-protection-bypass"]!==headers["x-vercel-protection-bypass"]))throw Error("Existing callback inventory mismatch");}
 const apply=process.argv.includes("--apply");console.log("BALDBOSS_TITLE_REGISTRATION_PLAN "+JSON.stringify({agents:agents.length,expectedTools:expected.length+1,apply,productionDisabled:true,noConnectionsCreated:true}));if(!apply)return;
 if(g.liveEnabled||process.env.BALDBOSS_TITLE_ROLLOUT_APPROVED!=="1")throw Error("Explicit validated rollout and paused admission required");
 const matches:{id:string;data:{name:string}}[]=[];for(let i=0;i<20;i++){const page=await api.listFunctions(i) as {items?:{id:string;data:{name:string}}[]};if(!Array.isArray(page.items))throw Error("Invalid function inventory");matches.push(...page.items.filter(f=>f.data?.name==="set_session_title"));if(page.items.length<100)break;if(i===19)throw Error("Incomplete function inventory");}if(matches.length>1)throw Error("Duplicate title registration");
 let id:string|undefined=matches[0]?.id;if(!id){const created=await api.createFunction({data:{name:"set_session_title",description:def.description,parameters:def.parameters},flow:"explicit",url:route,headers,prompt:def.prompt,receiveMessages:false}) as {id?:string};id=created.id;if(!id)throw Error("Unresolved registration; no automatic retry");}
 const fn=await api.getFunction(id);if(fn.data.name!=="set_session_title"||fn.flow!=="explicit"||fn.url!==route||fn.headers?.["x-baldboss-tool-secret"]!==headers["x-baldboss-tool-secret"]||fn.headers?.["x-vercel-protection-bypass"]!==headers["x-vercel-protection-bypass"]||stable(fn.data.parameters)!==stable(def.parameters))throw Error("Title function readback mismatch");
 for(const agent of agents){const old=agent.functions??[],next=[...new Set([...old,id])];const updated=old.includes(id)?agent:await api.patchAgent(agent.id,{functions:next});if(stable(updated.functions?.slice().sort())!==stable(next.slice().sort()))throw Error("Attachment readback mismatch; keep admission paused");}
 console.log("BALDBOSS_TITLE_REGISTRATION_VERIFIED "+JSON.stringify({agents:agents.length,tools:expected.length+1,noConnectionsCreated:true}));
}
main().catch(e=>{console.error("BALDBOSS_TITLE_REGISTRATION_FAILED",e instanceof Error?e.message:"unknown");process.exitCode=1;});
