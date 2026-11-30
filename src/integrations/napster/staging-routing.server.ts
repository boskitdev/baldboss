import "server-only";
import {ActivationError,activationStep} from "@/modules/sessions/activation-error";
import {randomUUID} from "node:crypto";
import {getNapsterReadClient} from "./client.server";
import {toolRegistry} from "./tool-contracts";
import {verifyClearProviderInventory} from "./inventory";
import {STAGING_AGENT,STAGING_ORIGIN,stagingDeployment} from "@/modules/sessions/execution-policy";
export async function prepareStagingRouting(agentId=STAGING_AGENT){
 if(!stagingDeployment())throw new ActivationError("STAGING_DEPLOYMENT_UNAVAILABLE");
 const secret=process.env.BALDBOSS_TOOL_CALLBACK_SECRET,bypass=process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET;
 if(!secret||secret.length<32||secret.length>512||!bypass||bypass.length>512||/[\r\n]/.test(bypass))throw new ActivationError("CALLBACK_CREDENTIAL_FORMAT");
 const api=getNapsterReadClient(),url=STAGING_ORIGIN+"/api/internal/provider-tool";
 await activationStep("PROVIDER_INVENTORY",()=>verifyClearProviderInventory(page=>api.listSessions(page)));
 const agent=await activationStep("PROVIDER_AGENT_READ",()=>api.getAgent(agentId));
 if(agent.functions?.length!==Object.keys(toolRegistry).length||new Set(agent.functions).size!==Object.keys(toolRegistry).length)throw new ActivationError("PROVIDER_ATTACHMENTS");
 const definitions=await activationStep("PROVIDER_TOOL_READ",()=>Promise.all(agent.functions!.map(id=>api.getFunction(id))));
 if(new Set(definitions.map(f=>f.data.name)).size!==Object.keys(toolRegistry).length||definitions.some(f=>f.flow!=="explicit"||!Object.hasOwn(toolRegistry,f.data.name)))throw new ActivationError("PROVIDER_TOOL_SCHEMA");
 // Probe authentication/binding without a real session or QStash publish.
 const payload=JSON.stringify({item_id:"staging-preflight",call_id:"staging-preflight",name:"get_session_state",arguments:{},metadata:{tags:{baldbossSession:randomUUID()}}});
 const post=(dest:string,body:string,headers:Record<string,string>)=>fetch(dest,{method:"POST",body,headers:{"Content-Type":"application/json","x-vercel-protection-bypass":bypass,...headers},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
 const probes=await activationStep("CALLBACK_TRANSPORT",()=>Promise.all([post(url,payload,{"x-baldboss-tool-secret":"invalid"}),post(url,payload,{"x-baldboss-tool-secret":secret}),post(STAGING_ORIGIN+"/api/internal/deadline","{}",{"Upstash-Signature":"invalid"})]));
 if(probes[0].status!==401||probes[1].status!==409||probes[2].status!==401)throw new ActivationError("CALLBACK_PREFLIGHT",probes.map(p=>p.status));
 for(const f of definitions){
  if(f.url===url&&f.headers?.["x-baldboss-tool-secret"]===secret&&f.headers?.["x-vercel-protection-bypass"]===bypass)continue;
  const tags=(f as {tags?:unknown}).tags;
  await activationStep("PROVIDER_TOOL_UPDATE",()=>api.putFunction(f.id,{data:f.data,flow:f.flow,url,headers:{...f.headers,"x-baldboss-tool-secret":secret,"x-vercel-protection-bypass":bypass},receiveMessages:f.receiveMessages??false,...(f.prompt!=null?{prompt:f.prompt}:{}),...(tags?{tags}:{})}));
 }
 const readback=await activationStep("PROVIDER_TOOL_READBACK",()=>Promise.all(agent.functions!.map(id=>api.getFunction(id))));
 if(readback.some((f,i)=>f.id!==definitions[i].id||f.data.name!==definitions[i].data.name||f.flow!=="explicit"||f.url!==url||f.headers?.["x-baldboss-tool-secret"]!==secret||f.headers?.["x-vercel-protection-bypass"]!==bypass))throw new ActivationError("PROVIDER_ROUTING_READBACK");
 const attached=await activationStep("PROVIDER_ATTACHMENT_READBACK",()=>api.getAgent(agentId));
 if(attached.functions?.length!==agent.functions.length||agent.functions.some(id=>!attached.functions?.includes(id)))throw new ActivationError("PROVIDER_ATTACHMENTS_CHANGED");
 await activationStep("PROVIDER_FINAL_INVENTORY",()=>verifyClearProviderInventory(page=>api.listSessions(page)));
 return {origin:STAGING_ORIGIN,tools:readback.length,invalidSecret:401,invalidBinding:409,invalidSignature:401,inventoryClear:true};
}
