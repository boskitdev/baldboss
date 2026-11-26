// Explicit read-only project inspection; never run automatically in deploy or CI.
if(process.env.VERCEL_ENV!=="preview")throw Error("Preview only");
const key=process.env.NAPSTER_API;if(!key)throw Error("Provider key missing");
const base="https://napster-api.napster.com";const t=performance.now();
const r=await fetch(base+"/public/agents?pageSize=100&pageIndex=0",{headers:{"X-Api-Key":key},redirect:"error",signal:AbortSignal.timeout(12000)});
console.log("Catalog HTTP",r.status,"latencyMs",Math.round(performance.now()-t));if(!r.ok)throw Error("Catalog unavailable");
const data=await r.json();const items=Array.isArray(data)?data:data.items;if(!Array.isArray(items))throw Error("Unexpected catalog");
console.log(JSON.stringify({count:items.length,nico:items.filter(a=>a.companionId==="f1de9c4c-911a-4e06-b6bb-276243a0b781").map(a=>({id:a.id,name:a.name,companionId:a.companionId}))}));
