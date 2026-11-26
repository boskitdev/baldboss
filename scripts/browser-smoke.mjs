// Explicit non-billable smoke test against the current deployed public application.
import {createRequire} from "node:module";
const load=createRequire("/tmp/bb-browser/package.json");
const {chromium}=load("playwright-core");
const mod=load("@sparticuz/chromium"),binary=mod.default||mod;
const origin="https://baldboss-boskit.vercel.app";
const share=process.env.BALDBOSS_BROWSER_SHARE;
if(share){const u=new URL(share);if(u.origin!==origin||!u.searchParams.has("_vercel_share"))throw Error("Invalid temporary browser access link");}
const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true,timeout:20000});
async function visit(page,path){
 let response;try{if(share){await page.goto(share,{waitUntil:"domcontentloaded",timeout:20000});}response=await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:25000});}
 catch{throw Error("Browser navigation failed; access link redacted");}
 const current=new URL(page.url());console.log("BROWSER_NAV",JSON.stringify({path,status:response?.status(),host:current.hostname,signIn:current.pathname.startsWith("/sign-in"),titleCategory:(await page.title()).includes("Vercel")?"vercel":(await page.title()).includes("BaldBoss")?"baldboss":"other"}));
}
try{
 for(const width of [375,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  page.setDefaultTimeout(10000);
  await visit(page,"/");
  // Clerk development instances may redirect once to establish a dev-browser cookie.
  const heading=page.getByRole("heading",{name:/Your idea/});
  try{await heading.waitFor({timeout:20000});}catch{const u=new URL(page.url());console.log("BROWSER_DIAGNOSTIC",JSON.stringify({host:u.hostname,titleCategory:(await page.title()).includes("Vercel")?"vercel":(await page.title()).includes("BaldBoss")?"baldboss":"other",bodyHasAuth:/authentication required|log in to vercel/i.test(await page.locator("body").innerText().catch(()=> "")),bodyHasIdea:(await page.locator("body").innerText().catch(()=> "")).includes("Your idea")}));throw Error("Landing heading unavailable");}
  const disabled=await page.getByRole("button",{name:/Meet the Boss/}).isDisabled();
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  await page.keyboard.press("Tab");const focus=await page.evaluate(()=>({tag:document.activeElement?.tagName,visible:document.activeElement instanceof HTMLElement&&document.activeElement.getBoundingClientRect().width>0}));
  console.log("BROWSER",JSON.stringify({width,liveDisabled:disabled,overflow,firstFocus:focus}));
  if(!disabled||overflow||!focus.visible||focus.tag==="BODY")throw Error("Landing acceptance failed");
  await page.close();
 }
 const page=await browser.newPage();page.setDefaultTimeout(15000);
 for(const path of ["/dashboard","/admin/studio/criteria"]){
  await visit(page,path);
  await page.waitForURL(u=>u.pathname.startsWith("/sign-in"),{timeout:25000});
  if(await page.getByText("Customer problem",{exact:true}).count()||await page.getByRole("heading",{name:"My Office"}).count())throw Error("Protected content leaked");
  console.log("SIGNED_OUT",path,"PASS");
 }
 await page.close();
}finally{await browser.close();}
