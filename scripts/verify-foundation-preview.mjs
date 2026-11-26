import { execFileSync } from "node:child_process";
if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||!process.env.DATABASE_URL||!process.env.DATABASE_URL_UNPOOLED)throw new Error("Explicit isolated preview environment required");
const env={...process.env,BALDBOSS_RUN_DB_TESTS:"1"};
const run=name=>{console.log("Foundation verification:",name);execFileSync("npm",["run",name],{stdio:"inherit",env});console.log("PASS",name);};
for(const name of ["db:verify:source","db:check","db:migrate","db:verify","db:migrate","db:verify","db:seed","db:seed","db:test:constraints","typecheck","test","lint","check:exposure","build"])run(name);
