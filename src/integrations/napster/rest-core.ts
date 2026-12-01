import { z } from "zod";
import {historyPageSchema,normalizeHistoryItems} from "./contracts";
import { agentListSchema,agentDetailSchema,connectionSchema,sessionSchema,providerId,isSettled,sessionValidationFields } from "./contracts";
const origin="https://napster-api.napster.com";
export class NapsterError extends Error {
 constructor(public readonly kind:"configuration"|"http"|"timeout"|"transport"|"invalid_response"|"unsettled",public readonly status?:number,public readonly retryAfterSeconds?:number,public readonly validationFields?:readonly string[],public readonly closedObservation?:{id:string;closedAt:number;sessionTag:unknown}){super("Napster "+kind);this.name="NapsterError";}
}
export function createNapsterReadClient(key:string,transport:typeof fetch=fetch){
 if(!key.trim())throw new NapsterError("configuration");
 async function request(path:string,method:"GET"|"DELETE"|"POST"|"PATCH"|"PUT"="GET",body?:unknown,timeoutMs=12000){
  let response:Response;
  try{response=await transport(origin+path,{method,headers:{"X-Api-Key":key,"Accept":"application/json",...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(timeoutMs)});}
  catch(e){throw new NapsterError(e instanceof Error&&(e.name==="TimeoutError"||e.name==="AbortError")?"timeout":"transport");}
  if(!response.ok){const raw=response.headers.get("retry-after");const n=raw===null?NaN:Number(raw);throw new NapsterError("http",response.status,Number.isFinite(n)&&n>=0?n:undefined);}
  if(method==="DELETE")return null;
  try{return await response.json();}catch{throw new NapsterError("invalid_response");}
 }
 function parse<T>(schema:z.ZodType<T>,data:unknown){const p=schema.safeParse(data);if(!p.success)throw new NapsterError("invalid_response");return p.data;}
 const getSession=async(id:string)=>{const expected=providerId.parse(id);const raw=await request("/public/sessions/"+encodeURIComponent(expected));const result=sessionSchema.safeParse(raw);if(!result.success)throw new NapsterError("invalid_response",undefined,undefined,sessionValidationFields(raw));if(result.data.id!==expected)throw new NapsterError("invalid_response",undefined,undefined,["id"]);return result.data;};
 const getSessionItems=async(id:string,maxMs=240000)=>{const until=Date.now()+Math.min(240000,Math.max(1,maxMs));
   const expected=providerId.parse(id),all:unknown[]=[];let total:number|undefined;
   for(let pageIndex=0;pageIndex<20;pageIndex++){
    const left=until-Date.now();if(left<=0)throw new NapsterError("timeout");const page=parse(historyPageSchema,await request("/public/sessions/"+encodeURIComponent(expected)+"/items?pageIndex="+pageIndex+"&pageSize=100","GET",undefined,Math.min(12000,left)));
    if(page.pageIndex!==undefined&&page.pageIndex!==pageIndex)throw new NapsterError("invalid_response");const count=page.filteredCount??page.totalCount;if(count!==undefined){if(total!==undefined&&total!==count)throw new NapsterError("invalid_response");total=count;}all.push(...page.items);if(total!==undefined&&all.length>total)throw new NapsterError("invalid_response");if(total!==undefined&&all.length===total||page.items.length<(page.pageSize??100)){if(total!==undefined&&all.length!==total)throw new NapsterError("invalid_response");return all;}
   }throw new NapsterError("invalid_response");};
 return {
  listAgents:async()=>parse(agentListSchema,await request("/public/agents")),
  getAgent:async(id:string)=>{const expected=providerId.parse(id);const a=parse(agentDetailSchema,await request("/public/agents/"+encodeURIComponent(expected)));if(a.id!==expected)throw new NapsterError("invalid_response");return a;},
  getSession,
  getSessionRaw:async(id:string)=>request("/public/sessions/"+encodeURIComponent(providerId.parse(id))),
  getAgentRaw:async(id:string)=>request("/public/agents/"+encodeURIComponent(providerId.parse(id))),
  getAgentChannel:async(id:string)=>request("/public/agents/"+encodeURIComponent(providerId.parse(id))+"/channels/webrtc"),
  getSessionItems,
  getSessionHistory:async(id:string,maxMs=240000)=>normalizeHistoryItems(await getSessionItems(id,maxMs)),
  // No automatic retry of non-idempotent creation.
  createConnection:async(agentId:string,sessionId:string,profile:Record<string,unknown>)=>parse(connectionSchema,await request("/public/agents/"+encodeURIComponent(providerId.parse(agentId))+"/connections","POST",{channelType:"webrtc",modality:"video",tags:{baldbossSession:z.uuid().parse(sessionId)},externalClientProfile:profile})),
  listFunctions:async(pageIndex=0)=>request("/public/functions?pageSize=100&pageIndex="+pageIndex),
  createFunction:async(input:unknown)=>request("/public/functions","POST",input),
  getFunction:async(id:string)=>parse(z.object({id:providerId,data:z.object({name:z.string(),description:z.string(),parameters:z.unknown()}).passthrough(),flow:z.enum(["implicit","explicit"]),prompt:z.string().nullable().optional(),url:z.string().nullable().optional(),headers:z.record(z.string(),z.string()).nullable().optional(),receiveMessages:z.boolean().optional()}).passthrough(),await request("/public/functions/"+encodeURIComponent(providerId.parse(id)))),
  putFunction:async(id:string,input:unknown)=>request("/public/functions/"+encodeURIComponent(providerId.parse(id)),"PUT",input),
  listSessions:async(pageIndex=0)=>parse(z.object({items:z.array(sessionSchema),totalCount:z.number().int().nonnegative().optional()}),await request("/public/sessions?pageSize=100&pageIndex="+z.number().int().min(0).max(100).parse(pageIndex))),
  patchAgent:async(id:string,patch:unknown)=>{const expected=providerId.parse(id);await request("/public/agents/"+encodeURIComponent(expected),"PATCH",patch);const a=parse(agentDetailSchema,await request("/public/agents/"+encodeURIComponent(expected)));if(a.id!==expected)throw new NapsterError("invalid_response");return a;},
  // Only call with a trusted server-owned connection binding. A DELETE response is never closure evidence.
  terminateAndInspect:async(id:string)=>{const expected=providerId.parse(id);let initial:Awaited<ReturnType<typeof getSession>>|undefined;
    try{initial=await getSession(expected);}catch(e){
      // A temporary status read outage must not prevent a stop attempt for an already trusted binding.
      if(!(e instanceof NapsterError)||!(e.kind==="timeout"||e.kind==="transport"||e.kind==="http"&&(e.status===404||(e.status??0)>=500)))throw e;
    }
    if(initial&&isSettled(initial))return initial;
    if(initial?.status!=="closed"&&initial?.status!=="failed"){try{await request("/public/connections/"+encodeURIComponent(expected),"DELETE");}catch(e){if(!(e instanceof NapsterError)||e.status===429)throw e;/* ambiguous result: inspect state rather than retry */}}
    let closedObservation:{id:string;closedAt:number;sessionTag:unknown}|undefined;
    for(let attempt=0;attempt<3;attempt++){const observed=await getSession(expected);if(isSettled(observed))return observed;if(observed.status==="closed"&&typeof observed.closedAt==="number"&&observed.closedAt>0)closedObservation={id:observed.id,closedAt:observed.closedAt,sessionTag:observed.tags?.baldbossSession};if(observed.status==="failed")break;if(attempt<2)await new Promise(r=>setTimeout(r,300*(attempt+1)));}throw new NapsterError("unsettled",undefined,undefined,undefined,closedObservation);}
 };
}
