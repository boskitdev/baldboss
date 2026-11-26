// Read-only inspection; never create connections or expose session content.
if(process.env.VERCEL_ENV!=="preview")throw Error("Preview only");
const key=process.env.NAPSTER_API;if(!key)throw Error("Provider key missing");
const origin="https://napster-api.napster.com";
const id=process.env.NAPSTER_VERIFY_AGENT_ID;if(!id||! /^[A-Za-z0-9_-]{1,200}$/.test(id))throw Error("Set NAPSTER_VERIFY_AGENT_ID explicitly");
async function get(path){const start=performance.now();const r=await fetch(origin+path,{headers:{"X-Api-Key":key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});console.log("PROVIDER_READ",JSON.stringify({path:path.split("?")[0],status:r.status,ms:Math.round(performance.now()-start)}));if(!r.ok)throw Error("Provider HTTP "+r.status);return r.json();}
const a=await get("/public/agents/"+id);if(a.id!==id||typeof a.companionId!=="string"||process.env.NAPSTER_VERIFY_COMPANION_ID&&a.companionId!==process.env.NAPSTER_VERIFY_COMPANION_ID)throw Error("Agent mapping mismatch");
console.log("AGENT_READBACK",JSON.stringify({match:true,mode:a.mode,voiceId:a.voiceId,useWebSearch:a.useWebSearch,disableIdleTimeout:a.disableIdleTimeout}));
let total=0,unsettled=0,closed=0;for(let i=0;i<20;i++){const page=await get("/public/sessions?pageSize=100&pageIndex="+i);if(!Array.isArray(page.items))throw Error("Unexpected session list");for(const s of page.items){total++;if(s.status==="closed"&&typeof s.cost==="number"&&s.closedAt>0)closed++;else unsettled++;}if(page.items.length<100||total===page.totalCount){console.log("SESSION_INVENTORY",JSON.stringify({total,closedWithCost:closed,unsettled,complete:true}));break;}if(i===19)throw Error("Inventory pagination limit");}
