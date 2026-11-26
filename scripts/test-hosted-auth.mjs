import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import assert from "node:assert/strict";
if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||!process.env.DATABASE_URL)throw new Error("Isolated preview required");
if(!process.env.CLERK_SECRET_KEY?.startsWith("sk_test_"))throw new Error("Clerk development instance required");
const target=new URL(process.env.BALDBOSS_HOSTED_TEST_URL??"");
if(target.protocol!=="https:"||!target.hostname.endsWith(".vercel.app")||!target.searchParams.has("_vercel_share"))throw new Error("Explicit protected preview test URL required");
const db=neon(process.env.DATABASE_URL);
let cookies=new Map(),userId;
async function targetFetch(path,token){
 let url=new URL(path,target.origin);url.searchParams.set("_vercel_share",target.searchParams.get("_vercel_share"));
 for(let i=0;i<6;i++){
  const headers={};if(token)headers.Authorization="Bearer "+token;if(cookies.size)headers.Cookie=[...cookies].map(([k,v])=>k+"="+v).join("; ");
  const response=await fetch(url,{headers,redirect:"manual",signal:AbortSignal.timeout(15000)});
  for(const c of response.headers.getSetCookie()){const first=c.split(";")[0],eq=first.indexOf("=");if(eq>0)cookies.set(first.slice(0,eq),first.slice(eq+1));}
  if(response.status>=300&&response.status<400&&response.headers.get("location")){
   const next=new URL(response.headers.get("location"),url);if(next.origin!==target.origin)return response;url=next;continue;
  }
  return response;
 }
 throw new Error("Preview redirect limit");
}
async function clerk(path,method="GET",body){
 const response=await fetch("https://api.clerk.com/v1"+path,{method,headers:{Authorization:"Bearer "+process.env.CLERK_SECRET_KEY,"Content-Type":"application/json"},signal:AbortSignal.timeout(15000),...(body?{body:JSON.stringify(body)}:{})});
 if(!response.ok){const error=await response.json().catch(()=>({}));throw new Error("Clerk "+method+" "+path.replace(/\/[^/]+$/,"/[id]")+" returned "+response.status+" "+(error.errors?.[0]?.code??"unknown"));}
 return response.json().catch(()=>({}));
}
if(process.argv[2]==="--cleanup-fixture"){
 const id=process.argv[3];if(!/^user_[A-Za-z0-9]+$/.test(id??""))throw Error("Explicit fixture ID required");
 const [row]=await db`SELECT id,display_name FROM users WHERE clerk_user_id=${id}`;
 if(!row||row.display_name!=="P1 Fixture")throw Error("Not the isolated test fixture");
 const identity=await clerk("/users/"+id).catch(()=>null);
 if(identity){
  if(identity.first_name!=="P1"||identity.last_name!=="Fixture"||!identity.email_addresses?.some(e=>e.email_address.endsWith("+clerk_test@example.com")))throw Error("Fixture identity mismatch");
  await clerk("/users/"+id,"DELETE");
 }
 await db`UPDATE users SET status='deleted',deleted_at=now() WHERE id=${row.id}`;
 console.log("PASS isolated fixture cleanup");
 process.exit(0);
}
const testPath="/api/admin/slug?namespace=criteria&slug=customer-problem";
try{
 const health=await targetFetch("/api/health");assert.equal(health.status,200,"Preview health");assert.equal((await health.json()).liveEnabled,false);
 const user=await clerk("/users","POST",{email_address:[randomUUID()+"+clerk_test@example.com"],first_name:"P1",last_name:"Fixture",skip_password_requirement:true,unsafe_metadata:{role:"admin"}});
 userId=user.id;if(!userId)throw new Error("Clerk test user creation returned no ID");
 const session=await clerk("/sessions","POST",{user_id:userId});
 async function token(){const result=await clerk("/sessions/"+session.id+"/tokens","POST",{});if(!result.jwt)throw new Error("Clerk session token unavailable");return result.jwt;}
 const denied=await targetFetch(testPath,await token());assert.equal(denied.status,403,"Ordinary user with unsafe admin metadata must be denied");assert.equal((await denied.json()).error,"Forbidden");
 const [row]=await db`SELECT id,role,status,granted_seconds FROM users WHERE clerk_user_id=${userId}`;
 assert.equal(row?.role,"user");assert.equal(row.granted_seconds,600);
 const office=await targetFetch("/dashboard",await token());assert.equal(office.status,200);const html=await office.text();assert.ok(html.includes("My Office")&&html.includes("600"),"Real authenticated dashboard");
 const [ledger]=await db`SELECT count(*)::int entries,sum(granted_delta_seconds)::int granted FROM usage_ledger WHERE user_id=${row.id}`;
 assert.deepEqual(ledger,{entries:1,granted:600});console.log("PASS hosted Clerk session, automatic provisioning, dashboard and ordinary admin denial");
 await db`UPDATE users SET status='blocked' WHERE id=${row.id}`;
 const blocked=await targetFetch(testPath,await token());assert.equal(blocked.status,403);assert.equal((await blocked.json()).error,"Account unavailable");console.log("PASS hosted blocked-user rejection");
 await db`UPDATE users SET status='deleted',deleted_at=now() WHERE id=${row.id}`;
}finally{
 if(userId)await clerk("/users/"+userId,"DELETE");
}
