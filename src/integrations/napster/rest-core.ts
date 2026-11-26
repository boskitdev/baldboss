import { z } from "zod";
import { agentListSchema,agentDetailSchema,sessionSchema,providerId,isSettled } from "./contracts";
const origin="https://napster-api.napster.com";
export class NapsterError extends Error {
 constructor(public readonly kind:"configuration"|"http"|"timeout"|"transport"|"invalid_response"|"unsettled",public readonly status?:number,public readonly retryAfterSeconds?:number){super("Napster "+kind);this.name="NapsterError";}
}
export function createNapsterReadClient(key:string,transport:typeof fetch=fetch){
 if(!key.trim())throw new NapsterError("configuration");
 async function request(path:string,method:"GET"|"DELETE"="GET"){
  let response:Response;
  try{response=await transport(origin+path,{method,headers:{"X-Api-Key":key,"Accept":"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});}
  catch(e){throw new NapsterError(e instanceof Error&&(e.name==="TimeoutError"||e.name==="AbortError")?"timeout":"transport");}
  if(!response.ok){const raw=response.headers.get("retry-after");const n=raw===null?NaN:Number(raw);throw new NapsterError("http",response.status,Number.isFinite(n)&&n>=0?n:undefined);}
  if(method==="DELETE")return null;
  try{return await response.json();}catch{throw new NapsterError("invalid_response");}
 }
 function parse<T>(schema:z.ZodType<T>,data:unknown){const p=schema.safeParse(data);if(!p.success)throw new NapsterError("invalid_response");return p.data;}
 const getSession=async(id:string)=>{const expected=providerId.parse(id);const result=parse(sessionSchema,await request("/public/sessions/"+encodeURIComponent(expected)));if(result.id!==expected)throw new NapsterError("invalid_response");return result;};
 return {
  listAgents:async()=>parse(agentListSchema,await request("/public/agents")),
  getAgent:async(id:string)=>{const expected=providerId.parse(id);const a=parse(agentDetailSchema,await request("/public/agents/"+encodeURIComponent(expected)));if(a.id!==expected)throw new NapsterError("invalid_response");return a;},
  getSession,
  // Only call with a trusted server-owned connection binding. A DELETE response is never closure evidence.
  terminateAndInspect:async(id:string)=>{const expected=providerId.parse(id);let initial:Awaited<ReturnType<typeof getSession>>|undefined;
    try{initial=await getSession(expected);}catch(e){
      // A temporary status read outage must not prevent a stop attempt for an already trusted binding.
      if(!(e instanceof NapsterError)||!(e.kind==="timeout"||e.kind==="transport"||e.kind==="http"&&(e.status===404||(e.status??0)>=500)))throw e;
    }
    if(initial&&isSettled(initial))return initial;
    if(initial?.status!=="closed"&&initial?.status!=="failed"){try{await request("/public/connections/"+encodeURIComponent(expected),"DELETE");}catch(e){if(!(e instanceof NapsterError)||e.status===429)throw e;/* ambiguous result: inspect state rather than retry */}}
    const observed=await getSession(expected);if(!isSettled(observed))throw new NapsterError("unsettled");return observed;}
 };
}
