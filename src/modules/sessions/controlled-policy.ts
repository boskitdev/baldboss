import {reservationPolicy} from "./admission";
export const CONTROLLED_TEST_CEILING=30000000n;
// No documented provider-native absolute cutoff has been verified. Never replace this with an environment-only assertion.
export function providerHardBoundVerified():boolean{return false;}
export function authorizedTestIdentity(clerkId:string,allowlist:string|undefined){return !!allowlist?.split(",").map(x=>x.trim()).filter(Boolean).includes(clerkId);}
export function controlledPolicy(raw:string|undefined){const p=reservationPolicy.parse(JSON.parse(raw??"null"));if(p.maxConcurrent!==1)throw Error("Controlled test concurrency must be one");return p;}
export function reserveBudgetAvailable(budget:bigint,charged:bigint,reserved:bigint){const cap=budget<CONTROLLED_TEST_CEILING?budget:CONTROLLED_TEST_CEILING;return cap-charged-reserved;}
export function controlledInfrastructureReady(){return !!(process.env.BALDBOSS_TOOL_CALLBACK_SECRET&&process.env.QSTASH_TOKEN&&process.env.QSTASH_CURRENT_SIGNING_KEY&&process.env.QSTASH_NEXT_SIGNING_KEY&&process.env.BALDBOSS_DEADLINE_URL);}
export function controlledReady(){return process.env.VERCEL_ENV==="production"&&providerHardBoundVerified()&&controlledInfrastructureReady()&&!!(process.env.BALDBOSS_TEST_RESERVATION_POLICY&&process.env.BALDBOSS_TEST_CLERK_IDS);}

