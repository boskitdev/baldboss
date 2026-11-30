import {publicOrigin} from "@/modules/sessions/public-execution";
import {stagingDeployment} from "@/modules/sessions/execution-policy";
import {callbackEnvironmentAllowed} from "@/modules/sessions/execution-request.server";
import {deadlineJob,verifySchedulerSignature} from "@/integrations/scheduler/qstash";
import {after} from "next/server";
import {recordSchedulerCallback,reconcileSchedulerOperations} from "@/integrations/scheduler/accounting.server";
import {runStageWatchdog} from "@/modules/sessions/stage-worker.server";
import {endControlledSession,recoverScheduledHistory} from "@/modules/sessions/connection.server";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(request:Request){
 const body=await request.text(),url=process.env.BALDBOSS_DEADLINE_URL,keys=[process.env.QSTASH_CURRENT_SIGNING_KEY??"",process.env.QSTASH_NEXT_SIGNING_KEY??""];
 if(!url||!keys.every(Boolean)||!verifySchedulerSignature(request.headers.get("Upstash-Signature")??"",body,url,keys))return Response.json({error:"Unauthorized"},{status:401});
 if(!callbackEnvironmentAllowed(request))return Response.json({error:"Unexpected callback origin"},{status:403});
 try{const job=deadlineJob.parse(JSON.parse(body));try{await recordSchedulerCallback(job,request.headers.get("Upstash-Message-Id"),request.headers.get("Upstash-Retried"));}catch{console.warn("Scheduler observation unavailable; executing deadline");}if(job.tickAt)await runStageWatchdog(job);else await endControlledSession(job.sessionId,"absolute_deadline",undefined,job);const messageId=request.headers.get("Upstash-Message-Id");try{await recordSchedulerCallback(job,messageId,request.headers.get("Upstash-Retried"),true);}catch{console.warn("Scheduler observation unavailable after deadline");}if(messageId&&/^[A-Za-z0-9_-]{1,200}$/.test(messageId))console.info("BALDBOSS_QSTASH_DELIVERED",JSON.stringify({messageId,sessionId:job.sessionId,generation:job.generation,scheduledAt:job.tickAt??job.deadline,receivedAt:Math.floor(Date.now()/1000)}));if(stagingDeployment()||publicOrigin())after(async()=>{try{await recoverScheduledHistory(job.sessionId);}catch{console.warn("Deferred history recovery unavailable");}try{await reconcileSchedulerOperations();}catch{console.warn("Deferred scheduler reconciliation unavailable");}});return Response.json({ok:true});}catch{return Response.json({error:"Deadline unresolved"},{status:503});}
}
