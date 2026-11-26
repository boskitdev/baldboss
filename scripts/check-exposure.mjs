import { readdirSync,readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
const ignored=new Set([".git","node_modules",".next","coverage",".vercel","out"]);
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=join(dir,e.name);return e.isDirectory()?(ignored.has(e.name)?[]:walk(p)):[p];});}
let paths;
try{paths=execFileSync("git",["ls-files","-z"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).split("\0").filter(Boolean);}catch{paths=walk(".");}
const blocked=paths.filter(p=>/(^|\/)(MASTER_PLAN[^/]*\.md|DATABASE_SCHEMA\.md|TASKS\.md|PROGRESS\.md|\.env(?!\.example$)[^/]*|[^/]+\.pem|[^/]+\.key)$|^docs\//i.test(p));
const patterns=[/sk_(?:test|live)_[A-Za-z0-9_-]{15,}/,/gh[pousr]_[A-Za-z0-9_]{20,}/,/github_pat_[A-Za-z0-9_]{20,}/,/postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@[^/\s]+/,/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/];
const leaks=[];
for(const p of paths){if(!/\.(?:ts|tsx|js|mjs|json|md|sql|ya?ml|css)$/.test(p)&&p!==".env.example")continue;const text=readFileSync(p,"utf8");if(patterns.some(pattern=>pattern.test(text)))leaks.push(p);}
if(blocked.length||leaks.length)throw new Error("Exposure scan failed; private paths: "+blocked.join(",")+"; possible credential paths: "+leaks.join(","));
console.log("Exposure scan passed:",paths.length,"source paths; no private tracking documents or recognized credential patterns.");
