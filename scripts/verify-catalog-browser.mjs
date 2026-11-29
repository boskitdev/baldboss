import {build} from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import {mkdtempSync,readFileSync,rmSync,mkdirSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
const real=process.argv.includes("--real"),tmp=mkdtempSync(join(tmpdir(),"bb-catalog-"));
let browser;
try{
 const installed=spawnSync("npm",["install","--prefix",tmp,"--no-save","--no-package-lock","--ignore-scripts","--no-audit","--no-fund","@sparticuz/chromium@131.0.1","puppeteer-core@23.10.4"],{stdio:"inherit",env:process.env,timeout:65000});if(installed.status!==0)throw Error("Browser unavailable");
 process.env.AWS_EXECUTION_ENV="AWS_Lambda_nodejs20.x";process.env.LD_LIBRARY_PATH="/tmp/al2023/lib:/tmp/al2/lib:/tmp";
 const require=createRequire(join(tmp,"package.json")),chromium=require("@sparticuz/chromium"),puppeteer=require("puppeteer-core");
 const catalog=real?JSON.parse(readFileSync("/tmp/baldboss-launch-catalog.json","utf8")):Array.from({length:6},(_,i)=>({id:"fixture-"+i,displayName:"Reviewer "+(i+1),specialization:["Product","Marketing","Engineering","Finance","Investment","Operations"][i],description:"Fixture",isDefault:i===0,portraitUrl:"/missing-"+i+".webp"}));
 if(catalog.length<1||new Set(catalog.map(b=>b.id)).size!==catalog.length)throw Error("Distinct registry records required");
 const featured=catalog.slice(0,6);
 const images=new Map();for(const b of catalog){const path="public"+b.portraitUrl;if(real&&b.imageVerified&&existsSync(path))images.set(b.portraitUrl,readFileSync(path));}
 // The fixture is not a Next server or a signed-in Clerk session. Only framework boundaries are stubbed.
 const stubs={
 "next/link":'export default function Link({href,prefetch,children,...props}){return <a href={href} {...props}>{children}</a>}',
 "next/navigation":'export function useRouter(){return {push:(href)=>{location.href=href}}}',
 "@clerk/nextjs":'export function useAuth(){return {isLoaded:true,isSignedIn:true}};export function UserButton(){return <span aria-label="Fixture account">●</span>}',
 "@/app/(protected)/meeting/actions":'export async function startMeeting(){throw Error("Fixture has no admission")}',
 "@touchcastllc/napster-companion-api":'export default {}'
 };
 const bundle=await build({entryPoints:["tests/browser/catalog-fixture.tsx"],bundle:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"fixture-framework-boundaries",setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(stubs,args.path)?{path:args.path,namespace:"fixture-stub"}:undefined);b.onLoad({filter:/.*/,namespace:"fixture-stub"},args=>({contents:stubs[args.path],loader:"jsx",resolveDir:process.cwd()}));}}]});
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync("src/app/globals.css","utf8"),{from:resolve("src/app/globals.css")})).css;
 browser=await puppeteer.launch({headless:true,args:chromium.args,executablePath:await chromium.executablePath(),env:process.env});mkdirSync("public/verification",{recursive:true});
 for(const [width,height] of [[1440,900],[1280,800],[390,844],[375,667]]){
  const page=await browser.newPage();page.on("pageerror",e=>console.error("BALDBOSS_FIXTURE_PAGE_ERROR",e.message));await page.setViewport({width,height});await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);await page.setRequestInterception(true);
  const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><div id="root"></div><script>window.catalog='+JSON.stringify(catalog).replace(/</g,"\\u003c")+';</script><script>'+bundle.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+'</script></body></html>';
  page.on("request",r=>{const u=new URL(r.url());if(u.pathname==="/"||u.pathname==="/boardroom"||u.pathname.startsWith("/prepare/"))return r.respond({status:200,contentType:"text/html; charset=utf-8",body:html});if(images.has(u.pathname))return r.respond({status:200,contentType:"image/webp",body:images.get(u.pathname)});return r.abort();});
  await page.goto("https://catalog.invalid/");await page.waitForSelector("[data-boss-card]");await page.waitForFunction(()=>Array.from(document.images).every(i=>i.complete));
  const observed=await page.evaluate(()=>({cards:[...document.querySelectorAll("[data-boss-card]")].map(e=>({href:e.getAttribute("href"),text:e.innerText,animation:getComputedStyle(e).animationName,rect:e.getBoundingClientRect().toJSON()})),overflow:document.documentElement.scrollWidth-innerWidth,loaded:[...document.images].filter(i=>i.naturalWidth>0).length}));
  if(observed.cards.length!==featured.length||observed.overflow>1||observed.cards.some((c,i)=>c.href!=="/prepare/"+catalog[i].id||!c.text.includes(catalog[i].displayName)||!c.text.includes(catalog[i].specialization)||c.animation!=="none"))throw Error("Catalog rendering failed "+JSON.stringify(observed));
  if(real&&observed.loaded!==featured.filter(b=>images.has(b.portraitUrl)).length)throw Error("Verified portrait not loaded");
  if(width===1440){await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"no-preference"}]);await new Promise(r=>setTimeout(r,1000));const card=await page.$("[data-boss-card]");const read=()=>card.evaluate(e=>getComputedStyle(e).transform);const rest=await read();await card.hover();await new Promise(r=>setTimeout(r,90));const mid=await read();await new Promise(r=>setTimeout(r,400));const lifted=await read();await page.mouse.move(0,0);await new Promise(r=>setTimeout(r,90));const returning=await read();await new Promise(r=>setTimeout(r,400));const back=await read();if(rest===mid||mid===lifted||returning===lifted||returning===back||back!==rest)throw Error("Hover intermediate motion failed "+JSON.stringify({rest,mid,lifted,returning,back}));console.log("BALDBOSS_HOVER_FRAMES "+JSON.stringify({rest,mid,lifted,returning,back}));}
  const screenshot=await page.screenshot({path:"public/verification/"+(real?"home":"catalog-fixture")+"-"+width+"x"+height+".png",fullPage:true});
  await page.focus("main a[href=\"/boardroom\"]");await page.keyboard.press("Tab");const keyboard=await page.evaluate(()=>document.activeElement?.getAttribute("href"));if(keyboard!=="/prepare/"+catalog[0].id)throw Error("Keyboard routing failed: "+keyboard);
  // Verify the actual rendered CTA and all directory records (framework routing is simulated).
  await Promise.all([page.waitForNavigation(),page.click('main a[href="/boardroom"]')]);await page.waitForSelector("[data-boardroom]");
  const directory=await page.evaluate(()=>({count:document.querySelectorAll("[data-boardroom] article").length,headers:document.querySelectorAll("header").length,overflow:document.documentElement.scrollWidth-innerWidth,links:[...document.querySelectorAll("[data-boardroom] article a")].map(e=>e.getAttribute("href"))}));
  if(directory.count!==catalog.length||directory.headers!==1||directory.overflow>1||directory.links.some((x,i)=>x!=="/prepare/"+catalog[i].id))throw Error("Directory layout "+JSON.stringify(directory));
  const board=await page.screenshot({path:"public/verification/"+(real?"boardroom":"boardroom-fixture")+"-"+width+"x"+height+".png",fullPage:true});
  await Promise.all([page.waitForNavigation(),page.click("[data-boardroom] article a")]);await page.waitForSelector("[data-room-profile]");
  const room=await page.evaluate(()=>{const profile=document.querySelector("[data-room-profile]"),form=document.querySelector("[data-room-form]");return {profile:profile.getBoundingClientRect().toJSON(),form:form.getBoundingClientRect().toJSON(),mic:profile.querySelectorAll('[aria-label="Microphone check"]').length,headers:document.querySelectorAll("header").length,allowance:profile.innerText.includes("20m 09s"),consent:!!form.querySelector('input[type="checkbox"]'),disabled:[...form.querySelectorAll("button")].some(b=>b.textContent.includes("Start meeting")&&b.disabled),overflow:document.documentElement.scrollWidth-innerWidth};});
  if(room.mic!==1||room.headers!==1||!room.allowance||!room.consent||!room.disabled||room.overflow>1||(width>=1024?room.profile.x<=room.form.x:room.profile.y>=room.form.y))throw Error("Room layout "+JSON.stringify(room));
  const roomShot=await page.screenshot({path:"public/verification/"+(real?"room":"room-fixture")+"-"+width+"x"+height+".png",fullPage:true});
  await Promise.all([page.waitForNavigation(),page.click('main a[href="/boardroom"]')]);await page.waitForSelector("[data-boardroom]");
  if(width===1440){for(const count of [1,3,8]){await page.goto("https://catalog.invalid/?count="+count);await page.waitForSelector("[data-boss-card]");if(await page.$$eval("[data-boss-card]",es=>es.length)!==Math.min(count,6))throw Error("Home feature limit");await page.goto("https://catalog.invalid/boardroom?count="+count);await page.waitForSelector("[data-boardroom]");if(await page.$$eval("[data-boardroom] article",es=>es.length)!==count)throw Error("Directory count");}}
  console.log("BALDBOSS_CATALOG_BROWSER "+JSON.stringify({real,width,height,cards:featured.length,loaded:observed.loaded,overflow:observed.overflow,keyboard:true,distinctRoutes:true,reducedMotion:true,directory:directory.count,room:true,screenshotSha256:createHash("sha256").update(screenshot).digest("hex"),boardSha256:createHash("sha256").update(board).digest("hex"),roomSha256:createHash("sha256").update(roomShot).digest("hex")}));
  await page.close();
 }
}finally{await browser?.close();rmSync(tmp,{recursive:true,force:true})}
