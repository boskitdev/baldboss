import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
function inventory(dir) {
 return readdirSync(dir, {withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(e=>{
  const p=join(dir,e.name);
  return e.isDirectory()?inventory(p):[[p,createHash("sha256").update(readFileSync(p)).digest("hex")]];
 });
}
const before=JSON.stringify(inventory("drizzle"));
execFileSync("npm",["run","db:generate"],{stdio:"inherit"});
if (before!==JSON.stringify(inventory("drizzle"))) throw new Error("Schema source differs from committed migration metadata");
console.log("Source drift check passed: no migration artifacts changed");
