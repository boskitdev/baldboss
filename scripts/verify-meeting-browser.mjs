import {build} from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import {mkdtempSync,readFileSync,rmSync,writeFileSync,mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
const tmp=mkdtempSync(join(tmpdir(),"bb-browser-"));
let browser;
try{
 const installed=spawnSync("npm",["install","--prefix",tmp,"--no-save","--no-package-lock","--ignore-scripts","--no-audit","--no-fund","@sparticuz/chromium@131.0.1","puppeteer-core@23.10.4"],{stdio:"inherit",env:process.env,timeout:65000});
 if(installed.status!==0)throw Error("Browser dependency installation unavailable");
 // The build container is not Lambda; explicitly select the packaged AL2023 shared-library payload.
 process.env.AWS_EXECUTION_ENV="AWS_Lambda_nodejs20.x";
 process.env.LD_LIBRARY_PATH="/tmp/al2023/lib:/tmp/al2/lib:/tmp";
 const require=createRequire(join(tmp,"package.json")),chromium=require("@sparticuz/chromium"),puppeteer=require("puppeteer-core");
 const bundle=await build({entryPoints:["tests/browser/meeting-fixture.tsx"],bundle:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync("src/app/globals.css","utf8"),{from:resolve("src/app/globals.css")})).css;
 browser=await puppeteer.launch({headless:true,args:chromium.args,executablePath:await chromium.executablePath(),env:process.env});
 mkdirSync("public/verification",{recursive:true});
 for(const [width,height] of [[1280,800],[390,844],[375,667]]){
  const page=await browser.newPage();await page.setViewport({width,height});
  await page.setRequestInterception(true);page.on("request",r=>r.url().startsWith("data:")||r.url()==="about:blank"?r.continue():r.abort());
  const js=bundle.outputFiles[0].text.replace(/<\/script/gi,"<\\/script");
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><div id="root"></div><script>'+js+'</script></body></html>');
  await page.waitForSelector("#offer",{visible:true});
  const loadingBefore=await page.$eval("[data-boss-frame]",e=>({height:e.getBoundingClientRect().height,width:e.getBoundingClientRect().width}));
  await page.evaluate(()=>{const mount=document.querySelector("[data-boss-player]"),frame=mount.parentElement;frame.dataset.playerPhase="loading";const preview=document.createElement("div");preview.id="sdk-preview-fixture";preview.style.cssText="height:1500px;width:100%;position:relative";preview.innerHTML="<p>Ask companion</p><div style=\"height:1200px\">Avatar preview</div>";mount.append(preview);});
  const loading=await page.evaluate(()=>{const frame=document.querySelector("[data-boss-frame]"),mount=frame.querySelector("[data-boss-player]"),r=frame.getBoundingClientRect();return {height:r.height,width:r.width,previewHidden:getComputedStyle(mount).visibility==="hidden",overlayVisible:getComputedStyle(frame.querySelector("[data-boss-loading]")).display!=="none",radius:getComputedStyle(frame).borderRadius};});
  if(Math.abs(loading.height-loadingBefore.height)>1||!loading.previewHidden||!loading.overlayVisible||loading.radius!=="0px")throw Error("SDK loading frame escaped "+JSON.stringify(loading));
  await page.evaluate(()=>{const frame=document.querySelector("[data-boss-frame]");frame.dataset.playerPhase="readyVideo";document.querySelector("#sdk-preview-fixture").remove();});
  await page.evaluate(()=>{const mount=document.querySelector("[data-boss-player]");window.__avatar=mount;const root=document.createElement("div");root.style.cssText="width:100%;height:100%;position:relative;border-radius:32px;filter:blur(4px);overflow:hidden";mount.append(root);const style=document.createElement("style");style.textContent="[data-boss-player] > div::after{content:\" \";position:absolute;inset:auto 0 0;height:60px;backdrop-filter:blur(12px);background:rgba(0,0,0,.3);z-index:10}";mount.append(style);window.__setBossFrame=(w,h)=>{const old=root.querySelector("video");const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d");ctx.fillStyle="#243746";ctx.fillRect(0,0,w,h);ctx.fillStyle="#e8b45f";ctx.fillRect(w*.35,h*.1,w*.3,h*.8);ctx.fillStyle="#fff";ctx.font="18px sans-serif";ctx.fillText("TOP",8,22);ctx.fillText("BOTTOM",8,h-5);const video=document.createElement("video");video.muted=true;video.autoplay=true;video.playsInline=true;video.style.cssText="width:100%;height:100%;object-fit:cover;display:block";video.srcObject=canvas.captureStream(5);root.append(video);if(old){old.srcObject?.getTracks().forEach(t=>t.stop());old.remove();}window.__fixtureCanvas=canvas;window.__fixtureStream=video.srcObject;ctx.fillRect(0,0,1,1);void video.play();};});
  const getFrame=()=>page.evaluate(()=>{const mount=document.querySelector("[data-boss-player]"),video=mount.querySelector("video"),m=mount.getBoundingClientRect(),v=video.getBoundingClientRect(),style=getComputedStyle(video);return {playerWidth:m.width,playerHeight:m.height,videoWidth:video.videoWidth,videoHeight:video.videoHeight,fit:style.objectFit,radius:style.borderRadius,parentRadius:getComputedStyle(video.parentElement).borderRadius,parentFilter:getComputedStyle(video.parentElement).filter,blurOverlay:getComputedStyle(video.parentElement,"::after").display,videoFillsMount:Math.abs(v.width-m.width)<1&&Math.abs(v.height-m.height)<1,unusedHeight:m.height-m.width*video.videoHeight/video.videoWidth,overflow:document.documentElement.scrollWidth-innerWidth,sameMount:window.__avatar===mount};});
  const waitFrame=async(w,h)=>{await page.waitForFunction((w,h)=>{const m=document.querySelector("[data-boss-player]"),v=m.querySelector("video");return v?.videoWidth===w&&v.videoHeight===h&&m.dataset.intrinsicFrame==="true"&&Math.abs(m.getBoundingClientRect().height-m.getBoundingClientRect().width*h/w)<1;},{},w,h);const framing=await getFrame();if(Math.abs(framing.unusedHeight)>1||framing.fit!=="contain"||framing.radius!=="0px"||framing.parentRadius!=="0px"||framing.parentFilter!=="none"||framing.blurOverlay!=="none"||!framing.videoFillsMount||!framing.sameMount||framing.overflow>1)throw Error("Boss intrinsic framing failed "+JSON.stringify({width,height,...framing}));console.log("BALDBOSS_BOSS_FRAME_VERIFIED "+JSON.stringify({width,height,...framing}));};
  // Deliberately use different ratios: no hardcoded fixture ratio can pass.
  for(const [w,h] of [[640,360],[400,500],[480,480],[640,360]]){await page.evaluate((w,h)=>window.__setBossFrame(w,h),w,h);await waitFrame(w,h);}
  const readyHeight=await page.$eval("[data-boss-frame]",e=>e.getBoundingClientRect().height);await page.$eval("[data-boss-frame]",e=>e.dataset.playerPhase="loading");await page.waitForFunction(()=>!document.querySelector("[data-boss-frame]").dataset.liveFrame);const reloading=await page.$eval("[data-boss-frame]",e=>e.getBoundingClientRect().height);if(Math.abs(readyHeight-reloading)>1)throw Error("Known ratio changed during loading");await page.$eval("[data-boss-frame]",e=>e.dataset.playerPhase="readyVideo");await waitFrame(640,360);console.log("BALDBOSS_LOADING_FRAME_VERIFIED "+JSON.stringify({width,height,loadingHeight:loading.height,readyHeight,reloading,previewHidden:loading.previewHidden,radius:loading.radius}));
  // Same mounted video must follow viewport resizing, without reconnecting.
  await page.setViewport({width:width-20,height});await waitFrame(640,360);await page.setViewport({width,height});await waitFrame(640,360);
  const framePng=await page.screenshot({path:"public/verification/boss-frame-"+width+"x"+height+".png",fullPage:true});
  console.log("BALDBOSS_BOSS_FRAME_SCREENSHOT "+JSON.stringify({width,height,screenshotSha256:createHash("sha256").update(framePng).digest("hex")}));
  const measure=()=>page.evaluate(()=>{const selectors=['[aria-label="Boss video"]','[aria-label="Your participant"]','[aria-label="Conversation"]','[aria-label="Meeting controls"]'];return selectors.map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.x,r.y,r.width,r.height];});});
  const before=await measure();await page.click("#talk");await page.waitForSelector('[aria-label="Provisional conversation"]');const pending=await page.evaluate(()=>!document.querySelector("[role=log] > article:last-of-type")?.textContent.includes("A longer reply"));if(!pending)throw Error("Unresolved response entered confirmed chronology");await page.waitForFunction(()=>document.querySelector("[role=log]")?.innerText.includes("Hi, boss."));const talking=await measure();
  const speech=await page.evaluate(()=>{const log=document.querySelector("[role=log]"),sub=document.querySelector('[aria-label="Approximate captions"]'),bar=document.querySelector('[aria-label="Meeting controls"]');return {ordered:log.innerText.indexOf("Ready when you are")>=0&&log.innerText.indexOf("Ready when you are")<log.innerText.indexOf("Hi, boss.")&&log.innerText.indexOf("Hi, boss.")<log.innerText.indexOf("A longer reply"),alignment:(()=>{const row=document.querySelector('[aria-label="Your participant"] > div'),a=row.children[0].getBoundingClientRect(),b=row.children[1].getBoundingClientRect(),c=row.children[2].getBoundingClientRect();return Math.abs(a.y+a.height/2-b.y-b.height/2)<1&&Math.abs(a.y+a.height/2-c.y-c.height/2)<1;})(),caption:!!sub,transparent:sub&&getComputedStyle(sub).backgroundColor==="rgba(0, 0, 0, 0)",centered:sub&&getComputedStyle(sub).textAlign==="center",controls:[...bar.querySelectorAll("button")].every(b=>b.getAttribute("aria-label")&&b.getBoundingClientRect().width>=44&&b.getBoundingClientRect().height>=44&&!b.innerText.trim())};});if(!Object.values(speech).every(Boolean))throw Error("Dynamic speech UI "+JSON.stringify(speech));console.log("BALDBOSS_DYNAMIC_SPEECH_BROWSER "+JSON.stringify({width,height,...speech}));
  await page.click("#offer");await page.waitForSelector("dialog[open]",{visible:true});const after=await measure();
  const result=await page.evaluate(()=>{const d=document.querySelector("dialog"),r=d.getBoundingClientRect(),inside=(x)=>{const b=x.getBoundingClientRect();return b.left>=0&&b.top>=0&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1;};return {modal:d.matches(":modal"),centerX:Math.abs(r.x+r.width/2-innerWidth/2),centerY:Math.abs(r.y+r.height/2-innerHeight/2),inside:inside(d),allActions:[...d.querySelectorAll("button")].every(inside),focus:d.contains(document.activeElement),sameAvatar:window.__avatar===document.querySelector("[data-boss-player]"),scrollX:document.documentElement.scrollWidth-innerWidth};});
  const delta=(a,b)=>Math.max(...a.flatMap((x,i)=>x.map((v,j)=>Math.abs(v-b[i][j]))));
  if(delta(before,talking)>1||delta(talking,after)>1||!result.modal||result.centerX>2||result.centerY>2||!result.inside||!result.allActions||!result.focus||!result.sameAvatar||result.scrollX>1)throw Error("Workspace geometry failed "+JSON.stringify({width,height,before,talking,after,result}));
  const png=await page.screenshot({path:"public/verification/meeting-"+width+"x"+height+".png"});
  await page.click('dialog button');await page.waitForFunction(()=>!document.querySelector("dialog[open]"));
  const restored=await page.evaluate(()=>document.activeElement?.id==="offer");
  if(!restored)throw Error("Dialog did not restore focus");
  console.log("BALDBOSS_BROWSER_VERIFIED "+JSON.stringify({width,height,captionLayoutDelta:delta(before,talking),modalLayoutDelta:delta(talking,after),...result,focusRestored:restored,screenshotSha256:createHash("sha256").update(png).digest("hex")}));
  await page.click("#verdict");await page.waitForSelector('dialog[open] [aria-label="Final meeting decision"]',{visible:true});const verdictAfter=await measure();
  const ending=await page.evaluate(()=>{const d=document.querySelector("dialog"),r=d.getBoundingClientRect();return {center:Math.abs(r.x+r.width/2-innerWidth/2)<2&&Math.abs(r.y+r.height/2-innerHeight/2)<2,visibleActions:[...d.querySelectorAll("button")].every(b=>{const x=b.getBoundingClientRect();return x.top>=0&&x.bottom<=innerHeight+1;}),sameAvatar:window.__avatar===document.querySelector("[data-boss-player]")};});
  if(!ending.center||!ending.visibleActions||!ending.sameAvatar||delta(talking,verdictAfter)>1)throw Error("Verdict geometry failed "+JSON.stringify(ending));
  const vpng=await page.screenshot({path:"public/verification/verdict-"+width+"x"+height+".png"});await page.click('dialog button');await page.waitForFunction(()=>!document.querySelector("dialog[open]"));
  console.log("BALDBOSS_VERDICT_BROWSER_VERIFIED "+JSON.stringify({width,height,...ending,layoutDelta:delta(talking,verdictAfter),screenshotSha256:createHash("sha256").update(vpng).digest("hex")}));
  await page.close();
 }
 const studio=await build({entryPoints:["tests/browser/studio-fixture.tsx"],bundle:true,write:false,format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"fixture-server-action",setup(b){b.onResolve({filter:/admin\/studio\/actions$/},()=>({path:"studio",namespace:"fixture-action"}));b.onLoad({filter:/.*/,namespace:"fixture-action"},()=>({contents:"export async function studioAction(previous,form){return form.get('operation')==='inspect-tools'?{tools:{bossId:form.get('id'),revision:4,checkedAt:'2026-11-28T00:00:00Z',attached:['get_session_state'],total:1,unreadable:0,unrecognized:0,nativeSearch:true}}:{success:'Fixture only: '+form.get('namespace')}}",loader:"js"}));}}]});
 for(const [width,height] of [[1280,800],[390,844]]){
  const page=await browser.newPage();await page.setViewport({width,height});const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.setRequestInterception(true);page.on("request",r=>r.url().startsWith("data:")||r.url()==="about:blank"?r.continue():r.abort());
  const js=studio.outputFiles[0].text.replace(/<\/script/gi,"<\\/script");
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body><div id="root"></div><script>'+js+'</script></body></html>');
  await page.waitForSelector("#edit",{visible:true});
  const before=await page.evaluate(()=>({body:document.body.innerText,overflow:document.documentElement.scrollWidth-innerWidth}));
  if(!before.body.includes("Fixture Reviewer")||!before.body.includes("Fixture Review v1")||before.overflow>1)throw Error("Registry render failed");
  const screenshot=await page.screenshot({path:"public/verification/studio-"+width+"x"+height+".png",fullPage:true});
  await page.$eval("#edit",e=>e.open=true);
  const cursors=await page.evaluate(()=>({button:getComputedStyle(document.querySelector("#edit button:not(:disabled)")).cursor,select:getComputedStyle(document.querySelector("#edit select")).cursor,summary:getComputedStyle(document.querySelector("#edit summary")).cursor,disabled:getComputedStyle(document.querySelector("#cursor-disabled")).cursor}));
  if(cursors.button!=="pointer"||cursors.select!=="pointer"||cursors.summary!=="pointer"||cursors.disabled!=="not-allowed")throw Error("Shared cursor regression "+JSON.stringify(cursors));
  await page.evaluate(()=>{const summary=[...document.querySelectorAll("summary")].find(e=>e.textContent?.startsWith("Tools & Capabilities"));summary.parentElement.open=true;});
  await page.evaluate(()=>[...document.querySelectorAll("button")].find(e=>e.textContent==="Check provider tools").click());
  await page.waitForFunction(()=>document.body.innerText.includes("Provider readback: 1/11"));
  console.log("BALDBOSS_TOOLS_CURSOR_BROWSER "+JSON.stringify({width,height,cursors,readbackRendered:true}));
  await page.evaluate(()=>{const d=[...document.querySelectorAll("#edit details")].find(e=>e.querySelector("summary")?.textContent==="The Pitch");if(!d)throw Error("Pitch editor missing");d.open=true;});
  const edit=await page.evaluate(()=>{const label=[...document.querySelectorAll("#edit label")].find(e=>e.textContent?.startsWith("Conversation instructions"));const field=label?.querySelector("textarea");if(!field)throw Error("Behavior editor missing");field.setAttribute("data-test","behavior");return field.value;});
  await page.$eval('[data-test="behavior"]',e=>{e.focus();const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set;setter.call(e,"");e.dispatchEvent(new Event("input",{bubbles:true}));});await page.type('[data-test="behavior"]',"Changed conversation guidance.");
  const saved=await page.evaluate(()=>{const raw=document.querySelector('#edit textarea[name="configuration"]');const config=JSON.parse(raw.value);return {behavior:config.meetingPolicyOverride.stagePlan.stages.pitch.behavior,overflow:document.documentElement.scrollWidth-innerWidth};});
  if(saved.behavior!=="Changed conversation guidance."||saved.overflow>1||errors.length)throw Error("Studio editor verification failed "+JSON.stringify({saved,errors,edit}));
  console.log("BALDBOSS_STUDIO_BROWSER_VERIFIED "+JSON.stringify({width,height,registryVisible:true,editableBehavior:true,overflow:saved.overflow,screenshotSha256:createHash("sha256").update(screenshot).digest("hex")}));
  await page.close();
 }
}finally{await browser?.close();rmSync(tmp,{recursive:true,force:true});}
