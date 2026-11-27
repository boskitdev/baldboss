import {deadlineJob,verifySchedulerSignature} from "@/integrations/scheduler/qstash";
import {runStageWatchdog} from "@/modules/sessions/stage-worker.server";
import {endControlledSession} from "@/modules/sessions/connection.server";
export const runtime="nodejs";
export const maxDuration=60;
export async function POST(request:Request){
 const body=await request.text(),url=process.env.BALDBOSS_DEADLINE_URL,keys=[process.env.QSTASH_CURRENT_SIGNING_KEY??"",process.env.QSTASH_NEXT_SIGNING_KEY??""];
 if(!url||!keys.every(Boolean)||!verifySchedulerSignature(request.headers.get("Upstash-Signature")??"",body,url,keys))return Response.json({error:"Unauthorized"},{status:401});
 try{const job=deadlineJob.parse(JSON.parse(body));if(job.tickAt)await runStageWatchdog(job);else await endControlledSession(job.sessionId,"absolute_deadline",undefined,job);return Response.json({ok:true});}catch{return Response.json({error:"Deadline unresolved"},{status:503});}
}
