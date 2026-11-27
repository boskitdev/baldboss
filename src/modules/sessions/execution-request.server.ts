import "server-only";
import {headers} from "next/headers";
import {ActivationError} from "./activation-error";
import {intendedStagingRequest,stagingDeployment,stagingConfigurationIssue} from "./execution-policy";
export async function stagingRequest(){const h=await headers();return intendedStagingRequest(h.get("host"),h.get("origin"));}
export async function assertStagingRequest(){const issue=stagingConfigurationIssue();if(issue)throw new ActivationError(issue);if(!await stagingRequest())throw new ActivationError("STAGING_REQUEST_ORIGIN");}
export function callbackEnvironmentAllowed(request:Request){
 // Existing production cleanup remains possible; no new production admissions are authorized by this candidate.
 if(process.env.VERCEL_ENV==="production")return true;
 return !!stagingDeployment()&&new URL(request.url).origin==="https://"+process.env.VERCEL_BRANCH_URL;
}
