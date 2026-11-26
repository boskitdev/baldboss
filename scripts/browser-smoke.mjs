// Explicit non-billable browser test. Temporary dependencies live outside the repository.
import {createRequire} from "node:module";
const load=createRequire("/tmp/bb-browser/package.json");
const {chromium}=load("playwright-core");
const mod=load("@sparticuz/chromium"),binary=mod.default||mod;
const origin="https://baldboss-boskit.vercel.app";
const browser=await chromium.launch({executablePath:await binary.executablePath(),args:binary.args,headless:true});
try{
 for(const width of [375,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const res=await page.goto(origin,{waitUntil:"domcontentloaded",timeout:30000});
  const heading=await page.getByRole("heading",{name:/Your idea/}).count(),disabled=await page.getByRole("button",{name:/Meet the Boss/}).isDisabled();
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  await page.keyboard.press("Tab");const focus=await page.evaluate(()=>document.activeElement?.tagName);
  console.log("BROWSER",JSON.stringify({width,status:res.status(),heading,liveDisabled:disabled,overflow,firstFocus:focus}));
  if(res.status()!==200||heading!==1||!disabled||overflow||focus==="BODY")throw Error("Landing acceptance failed");
  await page.close();
 }
 const page=await browser.newPage();
 for(const path of ["/dashboard","/admin"]){await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:30000});const redirected=!new URL(page.url()).pathname.startsWith(path);console.log("SIGNED_OUT",path,redirected);if(!redirected)throw Error("Protected route not redirected");}
 await page.close();
}finally{await browser.close();}
