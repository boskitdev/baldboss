import {spawnSync} from "node:child_process";
const r=spawnSync("npm",["audit","--json"],{encoding:"utf8",timeout:60000,maxBuffer:4*1024*1024});
try{const j=JSON.parse(r.stdout);console.log("AUDIT",JSON.stringify({exit:r.status,summary:j.metadata?.vulnerabilities,packages:Object.entries(j.vulnerabilities??{}).map(([name,v])=>({name,severity:v.severity,direct:v.isDirect,range:v.range,fixAvailable:v.fixAvailable}))}));}catch{console.log("AUDIT unavailable",r.status,r.error?.name);}
