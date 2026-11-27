import "server-only";
import {randomUUID} from "node:crypto";
import {getNapsterReadClient} from "./client.server";
import {toolRegistry} from "./tool-contracts";
import {verifyClearProviderInventory} from "./inventory";
import {STAGING_AGENT,STAGING_ORIGIN,stagingDeployment} from "@/modules/sessions/execution-policy";
export async function prepareStagingRouting(){
 if(!stagingDeployment())throw Error("Staging deployment unavailable");
 const secret=process.env.BALDBOSS_TOOL_CALLBACK_SECRET,bypass=process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET;
 if(!secret||secret.length<32||!bypass||bypass.length!==32)throw Error("Callback credentials unavailable");
 const api=getNapsterReadClient(),url=STAGING_ORIGIN+"/api/internal/provider-tool";
 await verifyClearProviderInventory(page=>api.listSessions(page));
 const agent=await api.getAgent(STAGING_AGENT);
 if(agent.functions?.length!==Object.keys(toolRegistry).length||new Set(agent.functions).size!==Object.keys(toolRegistry).length)throw Error("Existing tool attachment mismatch");
 const definitions=await Promise.all(agent.functions.map(id=>api.getFunction(id)));
 if(new Set(definitions.map(f=>f.data.name)).size!==Object.keys(toolRegistry).length||definitions.some(f=>f.flow!=="explicit"||!Object.hasOwn(toolRegistry,f.data.name)))throw Error("Existing provider tool schema mismatch");
 // Probe authentication/binding without a real session or QStash publish.
 const payload=JSON.stringify({item_id:"staging-preflight",call_id:"staging-preflight",name:"get_session_state",arguments:{},metadata:{tags:{baldbossSession:randomUUID()}}});
 const post=(dest:string,body:string,headers:Record<string,string>)=>fetch(dest,{method:"POST",body,headers:{"Content-Type":"application/json","x-vercel-protection-bypass":bypass,...headers},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
 const probes=await Promise.all([post(url,payload,{"x-baldboss-tool-secret":"invalid"}),post(url,payload,{"x-baldboss-tool-secret":secret}),post(STAGING_ORIGIN+"/api/internal/deadline","{}",{"Upstash-Signature":"invalid"})]);
 if(probes[0].status!==401||probes[1].status!==409||probes[2].status!==401)throw Error("Staging callback authentication or binding preflight failed");
 for(const f of definitions){
  if(f.url===url&&f.headers?.["x-baldboss-tool-secret"]===secret&&f.headers?.["x-vercel-protection-bypass"]===bypass)continue;
  const tags=(f as {tags?:unknown}).tags;
  await api.putFunction(f.id,{data:f.data,flow:f.flow,url,headers:{...f.headers,"x-baldboss-tool-secret":secret,"x-vercel-protection-bypass":bypass},receiveMessages:f.receiveMessages??false,...(f.prompt!=null?{prompt:f.prompt}:{}),...(tags?{tags}:{})});
 }
 const readback=await Promise.all(agent.functions.map(id=>api.getFunction(id)));
 if(readback.some((f,i)=>f.id!==definitions[i].id||f.data.name!==definitions[i].data.name||f.flow!=="explicit"||f.url!==url||f.headers?.["x-baldboss-tool-secret"]!==secret||f.headers?.["x-vercel-protection-bypass"]!==bypass))throw Error("Staging callback readback mismatch");
 const attached=await api.getAgent(STAGING_AGENT);
 if(attached.functions?.length!==agent.functions.length||agent.functions.some(id=>!attached.functions?.includes(id)))throw Error("Attachment changed");
 await verifyClearProviderInventory(page=>api.listSessions(page));
 return {origin:STAGING_ORIGIN,tools:readback.length,invalidSecret:401,invalidBinding:409,invalidSignature:401,inventoryClear:true};
}
