// Explicit one-message external delivery probe; no paid provider connections or database mutations.
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="live-hardening"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1")throw Error("Isolated preview required");
const url=process.env.BALDBOSS_DEADLINE_URL,q=new URL(process.env.QSTASH_URL),bypass=process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET;
if(url!=="https://baldboss-git-live-hardening-boskit.vercel.app/api/internal/deadline"||q.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(q.hostname)||q.username||q.password||q.port||q.search||q.hash||q.pathname!=="/")throw Error("Invalid configuration");
const log=(label,data)=>console.log("BALDBOSS_DELIVERY "+label+" "+JSON.stringify(data));
const token=process.env.QSTASH_TOKEN,auth={Authorization:"Bearer "+token};
const time=Math.floor(Date.now()/1000)+8,body=JSON.stringify({sessionId:"c2ad85c7-32b9-4f51-8182-9e706a7bdb4b",generation:"bb5a5685-d170-4695-9edb-68ab9411131c",deadline:time+120,tickAt:time});
const r=await fetch(q.origin+"/v2/publish/"+url,{method:"POST",redirect:"error",headers:{...auth,"Content-Type":"application/json","Upstash-Not-Before":String(time),"Upstash-Retries":"0","Upstash-Deduplication-Id":"baldboss-delivery-retry-20261127","Upstash-Label":"baldboss-delivery-retry-20261127","Upstash-Redact-Fields":"header[x-vercel-protection-bypass]","Upstash-Forward-x-vercel-protection-bypass":bypass},body,signal:AbortSignal.timeout(10000)});
log("publish",{status:r.status,scheduledAt:time});
if(!r.ok)throw Error("QStash publish HTTP "+r.status);
const {messageId}=await r.json();if(typeof messageId!=="string"||!/^msg_[A-Za-z0-9_-]{1,180}$/.test(messageId))throw Error("Invalid message ID");
log("id",{messageId});
for(let i=0;i<5;i++){
 await new Promise(resolve=>setTimeout(resolve,4000));
 const results=await Promise.all([fetch(q.origin+"/v2/logs?messageId="+encodeURIComponent(messageId),{headers:auth,redirect:"error",signal:AbortSignal.timeout(10000)}),fetch(q.origin+"/v2/messages/"+encodeURIComponent(messageId),{headers:auth,redirect:"error",signal:AbortSignal.timeout(10000)})]);
 const logs=results[0].ok?await results[0].json():{};
 const events=Array.isArray(logs.logs)?logs.logs.filter(e=>e.messageId===messageId).map(e=>({time:e.time,state:e.state,responseStatus:e.responseStatus})):null;
 log("status",{messageId,logsStatus:results[0].status,keys:Object.keys(logs),messageStatus:results[1].status,events});
 if(events?.some(e=>e.state==="DELIVERED"||e.state==="FAILED"))break;
}
