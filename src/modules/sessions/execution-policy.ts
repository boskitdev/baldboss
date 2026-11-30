// Trusted build/runtime metadata, not a client-provided branch or host.
export const STAGING_HOST="baldboss-git-live-hardening-boskit.vercel.app";
export const STAGING_ORIGIN="https://"+STAGING_HOST;
export const PRODUCTION_LIVE_ORIGIN="https://baldboss.vercel.app";
// The production domain shares the already-authorized live database and callback scheduler.
// It does not create a second quota or financial allocation.
export function productionLiveMirror(env:NodeJS.ProcessEnv=process.env):boolean{
 if(env.VERCEL_ENV!=="production"||env.BALDBOSS_LIVE_PRODUCTION_MIRROR!=="1"||env.BALDBOSS_PREVIEW_ISOLATED==="1"||env.BALDBOSS_RUN_DB_TESTS==="1"||env.VERCEL_GIT_COMMIT_REF!=="main"||env.VERCEL_GIT_REPO_OWNER!=="boskitdev"||env.VERCEL_GIT_REPO_SLUG!=="baldboss"||env.BALDBOSS_PUBLIC_ORIGIN!==PRODUCTION_LIVE_ORIGIN||env.BALDBOSS_DEADLINE_URL!==STAGING_ORIGIN+"/api/internal/deadline")return false;
 try{return ["ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech","ep-long-truth-bb53huab.c-15.us-east-1.aws.neon.tech"].includes(new URL(env.BALDBOSS_LIVE_DATABASE_URL??"").hostname)&&!!env.VERCEL_URL;}catch{return false;}
}
export const STAGING_BOSS="42adc270-2813-4785-a705-e758f44252bd";
export const STAGING_AGENT="6a571641-715a-4233-a916-fa49ecc9de0b";
export function stagingConfigurationIssue(env:NodeJS.ProcessEnv=process.env):string|null{
 if(productionLiveMirror(env))return null;
 if(env.VERCEL_ENV!=="preview")return "STAGING_ENV";
 if(env.BALDBOSS_LIVE_STAGING!=="1"||env.BALDBOSS_PREVIEW_ISOLATED!=="1"||env.BALDBOSS_RUN_DB_TESTS==="1")return "STAGING_FLAGS";
 if(env.VERCEL_GIT_COMMIT_REF!=="live-hardening"||env.VERCEL_GIT_REPO_OWNER!=="boskitdev"||env.VERCEL_GIT_REPO_SLUG!=="baldboss")return "STAGING_GIT";
 if(env.VERCEL_BRANCH_URL!==STAGING_HOST||env.BALDBOSS_DEADLINE_URL!==STAGING_ORIGIN+"/api/internal/deadline")return "STAGING_BRANCH_URL";
 const deployment=env.VERCEL_URL;if(!deployment||!/^baldboss-[a-z0-9]+-boskit\.vercel\.app$/.test(deployment))return "STAGING_DEPLOYMENT_URL";
 try{const db=new URL(env.DATABASE_URL??"");if(!["ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech","ep-long-truth-bb53huab.c-15.us-east-1.aws.neon.tech"].includes(db.hostname)||!["postgresql:","postgres:"].includes(db.protocol))return "STAGING_DATABASE";}catch{return "STAGING_DATABASE";}
 return null;
}
export function stagingDeployment(env:NodeJS.ProcessEnv=process.env):string|null{
 return stagingConfigurationIssue(env)===null?env.VERCEL_URL!:null;
}
export function stagingHandoffVerified(usage:unknown){const h=(usage as {stagingHandoff?:{environment?:string;productionDisabled?:boolean;productionBudgetLocked?:boolean;previousChargedMicrousd?:string;previousReservedMicrousd?:string}})?.stagingHandoff;return h?.environment==="live-hardening"&&h.productionDisabled===true&&h.productionBudgetLocked===true&&h.previousChargedMicrousd==="0"&&h.previousReservedMicrousd==="0";}
export function stagingActivated(usage:unknown){const deployment=stagingDeployment();const a=(usage as {liveExecution?:{deployment?:string;origin?:string}})?.liveExecution;return !!deployment&&stagingHandoffVerified(usage)&&a?.deployment===deployment&&a.origin===STAGING_ORIGIN;}
export function intendedStagingRequest(host:string|null,origin:string|null){return !productionLiveMirror()&&!!stagingDeployment()&&host===STAGING_HOST&&(origin===null||origin===STAGING_ORIGIN);}

// Explicit server-side allowlist of registry/agent pairs. The original approved pair remains the default.
export function approvedRegistryMapping(bossId:string,agentId:string,raw=process.env.BALDBOSS_TEST_BOSS_MAPPINGS){if(raw===undefined)return bossId===STAGING_BOSS&&agentId===STAGING_AGENT;try{const values:unknown=JSON.parse(raw);return Array.isArray(values)&&values.length<=50&&values.some(v=>v&&typeof v==="object"&&v.bossId===bossId&&v.agentId===agentId);}catch{return false;}}
