// One-time, explicit, non-billable configuration experiment. Never attaches tools or opens sessions.
import {readFileSync} from "node:fs";
if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_REGISTER_TOOLS_ONCE!=="1")throw Error("Explicit preview-only registration required");
const key=process.env.NAPSTER_API;if(!key)throw Error("Provider key missing");
const defs=JSON.parse(readFileSync(new URL("../src/integrations/napster/tool-definitions.json",import.meta.url),"utf8"));
const origin="https://companion-api.napster.com";
async function request(path,method="GET",body){const r=await fetch(origin+path,{method,headers:{"X-Api-Key":key,Accept:"application/json","Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(15000),body:body?JSON.stringify(body):undefined});console.log("FUNCTION_HTTP",method,path.split("?")[0],r.status);if(!r.ok)throw Error("Provider HTTP "+r.status);return r.json();}
async function list(){const all=[];for(let i=0;i<20;i++){const p=await request("/public/functions?pageSize=100&pageIndex="+i);if(!Array.isArray(p.items))throw Error("Invalid function catalog");all.push(...p.items);if(p.items.length<100||all.length===p.totalCount)return all;}throw Error("Pagination limit");}
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==="object")return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
function same(a,b){return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));}
function verify(v,name,def){if(!v||typeof v.id!=="string"||!/^[A-Za-z0-9_-]{1,200}$/.test(v.id)||v.data?.name!==name||v.flow!=="implicit"||!same(v.data?.parameters,def.parameters)||v.prompt!==def.prompt||v.url||v.receiveMessages===true)throw Error("Function configuration mismatch; no overwrite: "+name);return v;}
for(const [name,def] of Object.entries(defs)){
 let items=(await list()).filter(v=>v.data?.name===name);if(items.length>1)throw Error("Duplicate provider function: "+name);
 let v;if(items.length===1)v=verify(items[0],name,def);else{
  try{v=await request("/public/functions","POST",{data:{name,description:def.description,parameters:def.parameters},flow:"implicit",prompt:def.prompt,receiveMessages:false});}
  catch{items=(await list()).filter(v=>v.data?.name===name);if(items.length!==1)throw Error("Unresolved registration; no POST retry: "+name);v=items[0];}
 }
 const readback=verify(await request("/public/functions/"+encodeURIComponent(v.id)),name,def);console.log("FUNCTION_VERIFIED",JSON.stringify({name,id:readback.id,flow:readback.flow}));
}
console.log("FUNCTION_REGISTRATION_COMPLETE",Object.keys(defs).length,"unattached");
