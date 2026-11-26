// Explicit non-billable smoke test against the current deployed public application.
import {createRequire} from "node:module";
const load=createRequire("/tmp/bb-browser/package.json");
const {chromium}=load("playwright-core");
const mod=load("@sparticuz/chromium"),binary=mod.default||mod;
const origin="https://baldboss-boskit.vercel.app";
const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true,timeout:20000});
try{
 for(const width of [375,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  page.setDefaultTimeout(10000);
  await page.goto(origin,{waitUntil:"domcontentloaded",timeout:30000});
  // Clerk development instances may redirect once to establish a dev-browser cookie.
  const heading=page.getByRole("heading",{name:/Your idea/});
  await heading.waitFor({timeout:25000});
  const disabled=await page.getByRole("button",{name:/Meet the Boss/}).isDisabled();
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  await page.keyboard.press("Tab");const focus=await page.evaluate(()=>({tag:document.activeElement?.tagName,visible:document.activeElement instanceof HTMLElement&&document.activeElement.getBoundingClientRect().width>0}));
  console.log("BROWSER",JSON.stringify({width,liveDisabled:disabled,overflow,firstFocus:focus}));
  if(!disabled||overflow||!focus.visible||focus.tag==="BODY")throw Error("Landing acceptance failed");
  await page.close();
 }
 const page=await browser.newPage();page.setDefaultTimeout(15000);
 for(const path of ["/dashboard","/admin/studio/criteria"]){
  await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:30000});
  await page.waitForURL(u=>u.pathname.startsWith("/sign-in"),{timeout:25000});
  if(await page.getByText("Customer problem",{exact:true}).count()||await page.getByRole("heading",{name:"My Office"}).count())throw Error("Protected content leaked");
  console.log("SIGNED_OUT",path,"PASS");
 }
 await page.close();
}finally{await browser.close();}
