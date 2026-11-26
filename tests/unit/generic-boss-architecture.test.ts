import {expect,it} from "vitest";
import {readdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
// Dedicated test contains seed identifiers only to detect leaks into runtime.
const forbidden=/nico[\s_-]*dramma|\bnico\b|e7885820-0de2-4b21-8fa2-d033295b4888|f1de9c4c-911a-4e06-b6bb-276243a0b781|65e7623f-8341-481f-930c-fa69af4bde2f|product-idea-evaluation|defaultBossMeetingPolicy|\balloy\b/i;
function walk(dir:string):string[]{return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);}
it("does not embed the seeded Boss or rubric into runtime modules or generic diagnostics",()=>{
 const paths=[...walk("src"),"scripts/provider-readback.mjs","scripts/check-napster-catalog.mjs"].filter(p=>/\.(ts|tsx|json|mjs|js|css)$/.test(p));
 const violations=paths.filter(p=>forbidden.test(readFileSync(p,"utf8")));expect(violations).toEqual([]);
 console.log("Generic Boss architecture scanned",paths.length,"source files");
});
