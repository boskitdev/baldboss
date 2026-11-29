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
 const catalog=real?JSON.parse(readFileSync("/tmp/baldboss-launch-catalog.json","utf8")):Array.from({length:5},(_,i)=>({id:"fixture-"+i,displayName:"Reviewer "+(i+1),specialization:["Product","Marketing","Engineering","Finance","Investment"][i],description:"Fixture",isDefault:i===0,portraitUrl:"/missing-"+i+".webp"}));
 if(catalog.length!==5||new Set(catalog.map(b=>b.id)).size!==5)throw Error("Five distinct registry records required");
 const images=new Map();for(const b of catalog){const path="public"+b.portraitUrl;if(real&&b.imageVerified&&existsSync(path))images.set(b.portraitUrl,readFileSync(path));}
 const bundle=await build({entryPoints:["tests/browser/catalog-fixture.tsx"],bundle:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync("src/app/globals.css","utf8"),{from:resolve("src/app/globals.css")})).css;
 browser=await puppeteer.launch({headless:true,args:chromium.args,executablePath:await chromium.executablePath(),env:process.env});mkdirSync("public/verification",{recursive:true});
 for(const [width,height] of [[1280,800],[390,844],[375,667]]){
  const page=await browser.newPage();await page.setViewport({width,height});await page.emulateMediaFeatures([{name:"prefers-reduced-motion",value:"reduce"}]);await page.setRequestInterception(true);
  const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><div id="root"></div><script>window.catalog='+JSON.stringify(catalog).replace(/</g,"\\u003c")+';</script><script>'+bundle.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+'</script></body></html>';
  page.on("request",r=>{const u=new URL(r.url());if(u.pathname==="/")return r.respond({status:200,contentType:"text/html; charset=utf-8",body:html});if(images.has(u.pathname))return r.respond({status:200,contentType:"image/webp",body:images.get(u.pathname)});if(u.pathname.startsWith("/prepare/"))return r.respond({status:200,contentType:"text/plain",body:u.pathname});return r.abort();});
  await page.goto("https://catalog.invalid/");await page.waitForSelector("[data-boss-card]");await page.waitForFunction(()=>Array.from(document.images).every(i=>i.complete));
  const observed=await page.evaluate(()=>({cards:[...document.querySelectorAll("[data-boss-card]")].map(e=>({href:e.getAttribute("href"),text:e.innerText,animation:getComputedStyle(e).animationName,rect:e.getBoundingClientRect().toJSON()})),overflow:document.documentElement.scrollWidth-innerWidth,loaded:[...document.images].filter(i=>i.naturalWidth>0).length}));
  if(observed.cards.length!==5||observed.overflow>1||observed.cards.some((c,i)=>c.href!=="/prepare/"+catalog[i].id||!c.text.includes(catalog[i].displayName)||!c.text.includes(catalog[i].specialization)||c.animation!=="none"))throw Error("Catalog rendering failed "+JSON.stringify(observed));
  if(real&&observed.loaded!==images.size)throw Error("Verified portrait not loaded");
  const screenshot=await page.screenshot({path:"public/verification/"+(real?"home":"catalog-fixture")+"-"+width+"x"+height+".png",fullPage:true});
  await page.keyboard.press("Tab");await page.keyboard.press("Tab");const keyboard=await page.evaluate(()=>document.activeElement?.getAttribute("href"));if(keyboard!=="/prepare/"+catalog[0].id)throw Error("Keyboard routing failed: "+keyboard);
  // Exercise the production component's links; intercepted destination is not an authenticated room.
  for(const b of catalog){await page.goto("https://catalog.invalid/");await page.waitForSelector("[data-boss-card]");await Promise.all([page.waitForNavigation(),page.click('a[href="/prepare/'+b.id+'"]')]);if(new URL(page.url()).pathname!=="/prepare/"+b.id)throw Error("Selected Boss route mismatch");}
  console.log("BALDBOSS_CATALOG_BROWSER "+JSON.stringify({real,width,height,cards:5,loaded:observed.loaded,overflow:observed.overflow,keyboard:true,distinctRoutes:true,reducedMotion:true,screenshotSha256:createHash("sha256").update(screenshot).digest("hex")}));
  await page.close();
 }
}finally{await browser?.close();rmSync(tmp,{recursive:true,force:true})}
