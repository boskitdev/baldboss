import {callbackEnvironmentAllowed} from "@/modules/sessions/execution-request.server";
import {authenticToolHeader,providerToolCall} from "@/integrations/napster/tool-auth";
import {executeAuthenticatedProviderTool} from "@/modules/sessions/tools.server";
export const runtime="nodejs";export const maxDuration=30;
export async function POST(request:Request){if(!authenticToolHeader(request.headers.get("x-baldboss-tool-secret"),process.env.BALDBOSS_TOOL_CALLBACK_SECRET))return Response.json({error:"Unauthorized"},{status:401});if(!callbackEnvironmentAllowed(request))return Response.json({error:"Unexpected callback origin"},{status:403});try{const body=await request.text();if(body.length>500000)return Response.json({error:"Payload too large"},{status:413});const call=providerToolCall.parse(JSON.parse(body));const result=await executeAuthenticatedProviderTool(call);return Response.json(result);}catch{return Response.json({error:"Tool invocation rejected or unavailable"},{status:409});}}
