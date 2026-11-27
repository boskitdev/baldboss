import "server-only";
import {headers} from "next/headers";
import {intendedStagingRequest,stagingDeployment} from "./execution-policy";
export async function stagingRequest(){const h=await headers();return intendedStagingRequest(h.get("host"),h.get("origin"));}
export async function assertStagingRequest(){if(!await stagingRequest())throw Error("Restricted staging origin required");}
export function callbackEnvironmentAllowed(request:Request){
 // Existing production cleanup remains possible; no new production admissions are authorized by this candidate.
 if(process.env.VERCEL_ENV==="production")return true;
 return !!stagingDeployment()&&new URL(request.url).origin==="https://"+process.env.VERCEL_BRANCH_URL;
}
