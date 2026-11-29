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
 const bundle=await build({entryPoints:["tests/browser/catalog-fixture.tsx"],bundle:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync("src/app/globals.css","utf8"),{from:resolve("src/app/globals.css")})).css;
 browser=await puppeteer.launch({headless:true,args:chromium.args,executablePath:await chromium.executablePath(),env:process.env});mkdirSync("public/verification",{recursive:true});
 for(const [width,height] of [[1440,900],[1280,800],[390,844],[375,667]]){
  const page=await browser.newPage();await page.setViewport({width,height});await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);await page.setRequestInterception(true);
  const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><div id="root"></div><script>window.catalog='+JSON.stringify(catalog).replace(/</g,"\\u003c")+';</script><script>'+bundle.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+'</script></body></html>';
  page.on("request",r=>{const u=new URL(r.url());if(u.pathname==="/")return r.respond({status:200,contentType:"text/html; charset=utf-8",body:html});if(images.has(u.pathname))return r.respond({status:200,contentType:"image/webp",body:images.get(u.pathname)});if(u.pathname.startsWith("/prepare/"))return r.respond({status:200,contentType:"text/plain",body:u.pathname});return r.abort();});
  await page.goto("https://catalog.invalid/");await page.waitForSelector("[data-boss-card]");await page.waitForFunction(()=>Array.from(document.images).every(i=>i.complete));
  const observed=await page.evaluate(()=>({cards:[...document.querySelectorAll("[data-boss-card]")].map(e=>({href:e.getAttribute("href"),text:e.innerText,animation:getComputedStyle(e).animationName,rect:e.getBoundingClientRect().toJSON()})),overflow:document.documentElement.scrollWidth-innerWidth,loaded:[...document.images].filter(i=>i.naturalWidth>0).length}));
  if(observed.cards.length!==featured.length||observed.overflow>1||observed.cards.some((c,i)=>c.href!=="/prepare/"+catalog[i].id||!c.text.includes(catalog[i].displayName)||!c.text.includes(catalog[i].specialization)||c.animation!=="none"))throw Error("Catalog rendering failed "+JSON.stringify(observed));
  if(real&&observed.loaded!==featured.filter(b=>images.has(b.portraitUrl)).length)throw Error("Verified portrait not loaded");
  if(width===1440){await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"no-preference"}]);await new Promise(r=>setTimeout(r,1000));const card=await page.$("[data-boss-card]");const read=()=>card.evaluate(e=>getComputedStyle(e).transform);const rest=await read();await card.hover();await new Promise(r=>setTimeout(r,90));const mid=await read();await new Promise(r=>setTimeout(r,400));const lifted=await read();await page.mouse.move(0,0);await new Promise(r=>setTimeout(r,90));const returning=await read();await new Promise(r=>setTimeout(r,400));const back=await read();if(rest===mid||mid===lifted||returning===lifted||returning===back||back!==rest)throw Error("Hover intermediate motion failed "+JSON.stringify({rest,mid,lifted,returning,back}));console.log("BALDBOSS_HOVER_FRAMES "+JSON.stringify({rest,mid,lifted,returning,back}));}
  const screenshot=await page.screenshot({path:"public/verification/"+(real?"home":"catalog-fixture")+"-"+width+"x"+height+".png",fullPage:true});
  await page.keyboard.press("Tab");await page.keyboard.press("Tab");const keyboard=await page.evaluate(()=>document.activeElement?.getAttribute("href"));if(keyboard!=="/prepare/"+catalog[0].id)throw Error("Keyboard routing failed: "+keyboard);
  // Exercise the production component's links; intercepted destination is not an authenticated room.
  for(const b of featured){await page.goto("https://catalog.invalid/");await page.waitForSelector("[data-boss-card]");await Promise.all([page.waitForNavigation(),page.click('a[href="/prepare/'+b.id+'"]')]);if(new URL(page.url()).pathname!=="/prepare/"+b.id)throw Error("Selected Boss route mismatch");}
  console.log("BALDBOSS_CATALOG_BROWSER "+JSON.stringify({real,width,height,cards:featured.length,loaded:observed.loaded,overflow:observed.overflow,keyboard:true,distinctRoutes:true,reducedMotion:true,screenshotSha256:createHash("sha256").update(screenshot).digest("hex")}));
  await page.close();
 }
}finally{await browser?.close();rmSync(tmp,{recursive:true,force:true})}
