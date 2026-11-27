// Rasterize only the synthetic unit-test PDF. No actual account data is rendered or logged.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFile,unlink} from "node:fs/promises";
if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1")throw Error("Explicit isolated preview required");
const load=createRequire("/tmp/bb-browser/package.json"),{createCanvas,DOMMatrix,ImageData,Path2D}=load("@napi-rs/canvas");globalThis.DOMMatrix=DOMMatrix;globalThis.ImageData=ImageData;globalThis.Path2D=Path2D;
const {getDocument}=await import("/tmp/bb-browser/node_modules/pdfjs-dist/legacy/build/pdf.mjs");
const path="/tmp/bb-report-fixture.pdf";
try{const bytes=new Uint8Array(await readFile(path));const byteCount=bytes.byteLength;const doc=await getDocument({data:bytes,useSystemFonts:true,isEvalSupported:false}).promise;assert.ok(doc.numPages>1);let all="";
for(let i=1;i<=doc.numPages;i++){const p=await doc.getPage(i),v=p.getViewport({scale:0.9});assert.ok(Math.abs(p.view[2]-595.28)<1&&Math.abs(p.view[3]-841.89)<1);const txt=await p.getTextContent();const pageText=txt.items.map(x=>x.str??"").join(" ");all+=pageText;assert.ok(pageText.includes("BaldBoss | "+i+" / "+doc.numPages),"Missing page footer "+i);const footer=txt.items.find(x=>typeof x.str==="string"&&x.str.includes("BaldBoss |"));assert.ok(footer&&footer.transform[5]>8&&footer.transform[5]<45,"Footer outside page bottom");const canvas=createCanvas(Math.ceil(v.width),Math.ceil(v.height));await p.render({canvas,canvasContext:canvas.getContext("2d"),viewport:v}).promise;const b64=canvas.toBuffer("image/jpeg",70).toString("base64");for(let n=0;n<b64.length;n+=1500)console.log("SYNTHPDF "+i+" "+Math.floor(n/1500)+" "+b64.slice(n,n+1500));}
assert.match(all.normalize("NFC"),/Nguyễn Việt/);assert.match(all.normalize("NFC"),/Đánh giá ý tưởng/);assert.ok(!all.includes("PRIVATE-USER-FIXTURE"));console.log("PASS synthetic PDF visual A4 Unicode pages "+doc.numPages+" bytes "+byteCount);}
finally{await unlink(path);}
