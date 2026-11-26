import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
if(process.env.VERCEL_ENV!=="preview")throw Error("Read-only probe requires preview");
const key=process.env.NAPSTER_API;
console.log("NAPSTER_API configured:",!!key);
const pkg=JSON.parse(readFileSync("node_modules/@touchcastllc/napster-companion-api/package.json","utf8"));
console.log("SDK metadata",JSON.stringify({version:pkg.version,types:pkg.types,exports:pkg.exports,peerDependencies:pkg.peerDependencies}));
try{const d=readFileSync("node_modules/@touchcastllc/napster-companion-api/"+pkg.types,"utf8"); console.log("SDK declarations",d.split("\n").filter(s=>/export |muteMic|unmuteMic|isMicMuted|sendCommand|destroy|onData|onReady|onAvatarReady|onError|sessionId|DataChannelMessageType|function_call|speech_started/.test(s)).slice(0,90).join("\n"));}catch{console.log("Declarations path inspection needed");}
if(!key)throw Error("No server API credential");
const base="https://napster-api.napster.com";
async function get(path){
 const start=performance.now();
 try{const r=await fetch(base+path,{headers:{"X-Api-Key":key},redirect:"error",signal:AbortSignal.timeout(12000)});
 console.log("Provider GET",path.split("?")[0],r.status,Math.round(performance.now()-start)+"ms");
 if(!r.ok)return null;return await r.json();}catch(e){console.log("Provider GET failed",path.split("?")[0],e.name);return null;}
}
const list=await get("/public/agents?pageSize=100&pageIndex=0");
const items=Array.isArray(list)?list:list?.items;
if(Array.isArray(items)){
 const exact=items.filter(x=>/nico\s+dramma/i.test(x.name??""));
 console.log("Agent catalog",JSON.stringify({count:items.length,total:list.totalCount??null,nicoMatches:exact.map(x=>({id:x.id,name:x.name,companionId:x.companionId}))}));
 for(const a of exact.slice(0,3)){
 const detail=await get("/public/agents/"+encodeURIComponent(a.id));if(detail)console.log("Nico configuration",JSON.stringify({id:detail.id,name:detail.name,companionId:detail.companionId,mode:detail.mode,useWebSearch:detail.useWebSearch,disableIdleTimeout:detail.disableIdleTimeout,voiceId:detail.voiceId,providerSettingKeys:Object.keys(detail.providerSettings??{}),functionsCount:detail.functions?.length}));
 if(detail?.companionId){const c=await get("/public/companions/"+encodeURIComponent(detail.companionId));if(c)console.log("Companion metadata",JSON.stringify({id:c.id,firstName:c.firstName,lastName:c.lastName,status:c.status,previewUrlPresent:!!c.previewUrl,videoLoopUrlPresent:!!c.videoLoopUrl}));}
 }
}else{console.log("Agent list shape",list?Object.keys(list):null);}
const stock=await get("/public/companions/napster-stock?search=Nico%20Dramma&pageSize=20");console.log("Stock matches",JSON.stringify((stock?.items??[]).filter(x=>/nico/i.test(x.firstName??"")).map(x=>({id:x.id,firstName:x.firstName,lastName:x.lastName,status:x.status}))));
const session=await get("/public/sessions?pageSize=1&pageIndex=0");console.log("Session read-only shape",JSON.stringify({total:session?.totalCount??null,fields:Object.keys(session?.items?.[0]??{}),costFieldPresent:session?.items?.[0]?Object.hasOwn(session.items[0],"cost"):false}));
