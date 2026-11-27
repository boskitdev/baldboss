// Explicit isolated-preview operational probe. No connections, mutations, or secret logging.
const required=["NAPSTER_API","QSTASH_TOKEN","QSTASH_CURRENT_SIGNING_KEY","QSTASH_NEXT_SIGNING_KEY","BALDBOSS_DEADLINE_URL","BALDBOSS_CALLBACK_AUTOMATION_SECRET","BALDBOSS_TOOL_CALLBACK_SECRET","CLERK_SECRET_KEY","DATABASE_URL"];
const out=(label,data)=>console.log("BALDBOSS_OPS "+label+" "+JSON.stringify(data));
if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||process.env.VERCEL_GIT_COMMIT_REF!=="live-hardening"){throw Error("Isolated live-hardening preview required");}
out("presence",Object.fromEntries([...required,"BALDBOSS_TEST_CLERK_IDS","ADMIN_USER_IDS","BALDBOSS_TEST_RESERVATION_POLICY","QSTASH_URL"].map(k=>[k,!!process.env[k]])));
const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(x)?x:null;
const items=x=>Array.isArray(x)?x:Array.isArray(x?.items)?x.items:null;
const napster="https://napster-api.napster.com";
const nq=async(label,path,select)=>{
 try{const r=await fetch(napster+path,{headers:{"X-Api-Key":process.env.NAPSTER_API,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!r.ok){out(label,{status:r.status});return;}const j=await r.json();out(label,{status:r.status,...select(j)});}
 catch(e){out(label,{error:e?.name??"Error"});}
};
await nq("agents","/public/agents",j=>({count:items(j)?.length??null,nico:items(j)?.filter(a=>a.name==="Nico Dramma").map(a=>({id:id(a.id),companionId:id(a.companionId),mode:a.mode,voiceId:id(a.voiceId),useWebSearch:a.useWebSearch}))??[]}));
await nq("historicalAgent","/public/agents/e7885820-0de2-4b21-8fa2-d033295b4888",j=>({id:id(j.id),companionId:id(j.companionId),functions:Array.isArray(j.functions)?j.functions.map(id):[]}));
await nq("stock","/public/companions/napster-stock?search=Nico%20Dramma&pageSize=100",j=>({count:items(j)?.length??null,results:items(j)?.filter(a=>/nico/i.test(String(a.name??a.displayName??""))).map(a=>({id:id(a.id),name:a.name??a.displayName}))??[]}));
await nq("tools","/public/functions",j=>({count:items(j)?.length??null,functions:items(j)?.map(a=>({id:id(a.id),name:id(a.data?.name??a.name)}))??[]}));
await nq("sessions","/public/sessions?pageSize=1&pageIndex=0",j=>({count:items(j)?.length??null,totalCount:typeof j.totalCount==="number"?j.totalCount:null}));
try{const q=new URL(process.env.QSTASH_URL||"https://qstash.upstash.io");
 if(q.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(q.hostname)||q.username||q.password||q.port||q.search||q.hash||q.pathname!=="/")throw Error("Invalid QStash origin");
 const r=await fetch(q.origin+"/v2/schedules",{headers:{Authorization:"Bearer "+process.env.QSTASH_TOKEN},redirect:"error",signal:AbortSignal.timeout(15000)});
 out("qstash",{status:r.status,regionHost:q.hostname,count:r.ok?items(await r.json())?.length??null:null});
}catch(e){out("qstash",{error:e?.name??"Error"});}
