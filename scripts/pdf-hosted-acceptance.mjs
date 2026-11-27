// Explicit isolated fixture only. Tests actual deployed PDF route, not a provider connection.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import {neon} from "@neondatabase/serverless";
if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||process.env.BALDBOSS_RUN_HOSTED_ACCEPTANCE!=="1"||!process.env.CLERK_SECRET_KEY?.startsWith("sk_test_"))throw Error("Explicit isolated preview fixture required");
const target=new URL(process.env.BALDBOSS_HOSTED_TEST_URL??"");
if(target.protocol!=="https:"||!target.hostname.endsWith(".vercel.app")||!target.searchParams.has("_vercel_share"))throw Error("Explicit protected preview URL required");
const db=neon(process.env.DATABASE_URL),load=createRequire("/tmp/bb-browser/package.json"),cookies=new Map();
let identity,uid,rid,step="clerk identity";
async function clerk(path,method="GET",body){const r=await fetch("https://api.clerk.com/v1"+path,{method,headers:{Authorization:"Bearer "+process.env.CLERK_SECRET_KEY,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("Clerk status "+r.status);return r.json().catch(()=>({}));}
async function request(path,token){
 let url=new URL(path,target.origin);
 for(let i=0;i<6;i++){
  if(url.origin!==target.origin)throw Error("Unexpected redirect origin");
  const response=await fetch(url,{redirect:"manual",headers:{...(token?{Authorization:"Bearer "+token}:{}),...(cookies.size?{Cookie:[...cookies].map(([k,v])=>k+"="+v).join("; ")}:{})},signal:AbortSignal.timeout(30000)});
  for(const c of response.headers.getSetCookie()){const p=c.split(";",1)[0],eq=p.indexOf("=");if(eq>0)cookies.set(p.slice(0,eq),p.slice(eq+1));}
  const next=response.headers.get("location");if(response.status>=300&&response.status<400&&next){url=new URL(next,url);continue;}
  return response;
 }throw Error("Redirect limit");
}
try{
 const user=await clerk("/users","POST",{email_address:[randomUUID()+"+clerk_test@example.com"],first_name:"PDF",last_name:"Fixture",skip_password_requirement:true});identity=user.id;
 const session=await clerk("/sessions","POST",{user_id:identity});async function token(){return (await clerk("/sessions/"+session.id+"/tokens","POST",{})).jwt;}
 step="preview access";const access=await request(target.href,await token());console.log("Preview access HTTP",access.status);
 step="provision";const office=await request("/dashboard",await token());assert.equal(office.status,200);assert.match(await office.text(),/My Office/);
 const [u]=await db.query("select id,role,granted_seconds from users where clerk_user_id=$1",[identity]);uid=u.id;assert.equal(u.role,"user");assert.equal(u.granted_seconds,600);
 step="report fixture";const [f]=await db.query("SELECT s.boss_id,s.rubric_version_id,s.config_snapshot,r.snapshot FROM sessions s JOIN evaluation_reports r ON r.session_id=s.id JOIN users u ON u.id=s.user_id WHERE u.clerk_user_id LIKE 'fixture-owner-%' AND s.status='completed' ORDER BY s.created_at DESC LIMIT 1");assert.ok(f);
 const mid=randomUUID();rid=randomUUID();const snap=f.snapshot;
 snap.original={summary:"Khởi nghiệp — Đánh giá ý tưởng. Nguyễn Việt, tiếng Việt, cà phê. Crème brûlée. Ελληνικά. Кириллица. "+("A synthetic proposal paragraph for verifying line wrap and pagination. ".repeat(45)),fields:{market:"Khách hàng tiềm năng",price:"20"}};
 snap.research=[{claim:"Synthetic source",summary:"URL wrapping sample",sourceTitle:"Example",sourceUrl:"https://example.test/"+"segment-".repeat(48),verificationStatus:"unverified_source"}];
 await db.query("INSERT INTO sessions(id,user_id,boss_id,rubric_version_id,title,status,current_stage,config_snapshot,admission_key,budget_pool,expires_at,ended_at,reconciled_at,next_timeline_sequence) VALUES($1,$2,$3,$4,'PDF synthetic evaluation','completed','verdict',$5::jsonb,$6,'public',now(),now(),now(),2)",[mid,uid,f.boss_id,f.rubric_version_id,JSON.stringify(f.config_snapshot),randomUUID()]);
 await db.query("INSERT INTO evaluation_reports(id,session_id,status,snapshot,finalized_at) VALUES($1,$2,'complete',$3::jsonb,now())",[rid,mid,JSON.stringify(snap)]);
 await db.query("INSERT INTO session_messages(session_id,sequence,speaker,stage,content,started_at) VALUES($1,1,'user','pitch','PRIVATE-USER-FIXTURE',now())",[mid]);
 step="actual hosted PDF";const response=await request("/api/reports/"+mid+"/pdf",await token());console.log("PDF endpoint HTTP",response.status);assert.equal(response.status,200);assert.equal(response.headers.get("content-type"),"application/pdf");const pdf=new Uint8Array(await response.arrayBuffer());assert.equal(Buffer.from(pdf.subarray(0,5)).toString(),"%PDF-");
 step="render and extract";const {createCanvas,DOMMatrix,ImageData,Path2D}=load("@napi-rs/canvas");globalThis.DOMMatrix=DOMMatrix;globalThis.ImageData=ImageData;globalThis.Path2D=Path2D;
 const {getDocument}=await import("/tmp/bb-browser/node_modules/pdfjs-dist/legacy/build/pdf.mjs");const doc=await getDocument({data:pdf,useSystemFonts:true,isEvalSupported:false}).promise;assert.ok(doc.numPages>1);let all="";
 for(let i=1;i<=doc.numPages;i++){const p=await doc.getPage(i),v=p.getViewport({scale:0.8});assert.ok(Math.abs(p.view[2]-595.28)<1&&Math.abs(p.view[3]-841.89)<1);const txt=await p.getTextContent();all+=txt.items.map(x=>x.str??"").join(" ");const canvas=createCanvas(Math.ceil(v.width),Math.ceil(v.height));await p.render({canvas,canvasContext:canvas.getContext("2d"),viewport:v}).promise;const b64=canvas.toBuffer("image/jpeg",65).toString("base64");for(let n=0;n<b64.length;n+=1200)console.log("SYNTHPDF "+i+" "+Math.floor(n/1200)+" "+b64.slice(n,n+1200));}
 assert.match(all.normalize("NFC"),/Nguyễn Việt/);assert.match(all.normalize("NFC"),/Đánh giá ý tưởng/);assert.ok(!all.includes("PRIVATE-USER-FIXTURE"));console.log("PASS hosted PDF A4/Unicode/transcript exclusion; pages "+doc.numPages+" bytes "+pdf.byteLength);
}catch(e){console.error("PDF HOSTED FAILED at "+step+" ("+(e instanceof Error?e.name:"unknown")+")");process.exitCode=1;}finally{if(uid)await db.query("update users set status='deleted',deleted_at=now() where id=$1",[uid]);if(identity)await clerk("/users/"+identity,"DELETE");}
