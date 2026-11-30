import {isLiveNapster} from "@/modules/sessions/public-execution";
import {createHash,createHmac,timingSafeEqual} from "node:crypto";
import {z} from "zod";
import {clockPolicy,meetingTiming,activeLimit,activateClock} from "@/modules/sessions/meeting-clock";
export const deadlineJob=z.object({sessionId:z.uuid(),generation:z.uuid(),deadline:z.number().int().positive(),tickAt:z.number().int().positive().optional()}).strict().refine(j=>j.tickAt===undefined||j.tickAt<j.deadline,"Tick must precede absolute deadline");
export type DeadlineJob=z.infer<typeof deadlineJob>;
export function verifySchedulerSignature(signature:string,body:string,url:string,keys:string[],now=Math.floor(Date.now()/1000)){
 try{
  if(signature.length>8192||body.length>8192)return false;
  const [header,payload,mac,...extra]=signature.split(".");if(extra.length||!header||!payload||!mac)return false;
  const h=JSON.parse(Buffer.from(header,"base64url").toString());if(h.alg!=="HS256")return false;
  const p=z.object({iss:z.literal("Upstash"),sub:z.literal(url),exp:z.number().int(),nbf:z.number().int(),iat:z.number().int(),body:z.string()}).parse(JSON.parse(Buffer.from(payload,"base64url").toString()));
  if(p.exp<now||p.nbf>now||p.iat>now+30)return false;
  const hash=createHash("sha256").update(body).digest("base64url");if(p.body.replace(/=+$/,"")!==hash)return false;
  const supplied=Buffer.from(mac,"base64url");return keys.filter(Boolean).some(key=>{const expected=createHmac("sha256",key).update(header+"."+payload).digest();return supplied.length===expected.length&&timingSafeEqual(supplied,expected);});
 }catch{return false;}
}
export function legacySchedulerLabel(job:DeadlineJob){return "bb-"+job.generation+(job.tickAt===undefined?"-absolute":"-tick-"+job.tickAt);}
export function schedulerDeduplicationId(job:DeadlineJob){return createHash("sha256").update(job.sessionId+"|"+job.generation+"|"+job.deadline+"|"+(job.tickAt??"absolute")).digest("hex").slice(0,32);}
export function schedulerLabel(job:DeadlineJob){return "bb-"+schedulerDeduplicationId(job);}
export class SchedulerPublishError extends Error{
 constructor(public readonly code:string,public readonly httpStatus?:number){super(code);this.name="SchedulerPublishError";}
}
export function schedulerPublishDiagnostic(e:unknown){return e instanceof SchedulerPublishError?{code:e.code,httpStatus:e.httpStatus}:{code:"SCHEDULER_TRANSPORT_OR_STATE"};}
export async function scheduleDeadline(job:DeadlineJob,config:{token:string;url:string;protectionHeader?:string;origin?:string},transport:typeof fetch=fetch){
 const data=deadlineJob.parse(job),url=new URL(config.url);if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/api/internal/deadline"||!config.token)throw Error("Scheduler not configured");
 const origin=new URL(config.origin??"https://qstash.upstash.io");if(origin.protocol!=="https:"||!/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(origin.hostname)||origin.username||origin.password||origin.port||origin.search||origin.hash||origin.pathname!=="/")throw Error("Invalid QStash origin");
 const r=await transport(origin.origin+"/v2/publish/"+url.href,{method:"POST",headers:{Authorization:"Bearer "+config.token,"Content-Type":"application/json","Upstash-Not-Before":String(data.tickAt??data.deadline),"Upstash-Retries":"3","Upstash-Label":schedulerLabel(data),"Upstash-Deduplication-Id":schedulerDeduplicationId(data),...(config.protectionHeader?{"Upstash-Forward-x-vercel-protection-bypass":config.protectionHeader,"Upstash-Redact-Fields":"header[x-vercel-protection-bypass]"}:{})},body:JSON.stringify(data),redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok){const raw=await r.text().catch(()=>"");const code=/deduplication/i.test(raw)?"QSTASH_DEDUPLICATION_REJECTED":/label/i.test(raw)?"QSTASH_LABEL_REJECTED":/not.before|timestamp|delay/i.test(raw)?"QSTASH_TIME_REJECTED":"QSTASH_HTTP_REJECTED";throw new SchedulerPublishError(code,r.status);}const parsed=z.object({messageId:z.string().min(1)}).safeParse(await r.json().catch(()=>null));if(!parsed.success)throw new SchedulerPublishError("QSTASH_ACK_INVALID",r.status);return parsed.data.messageId;
}

export function schedulerConfig(){return {token:process.env.QSTASH_TOKEN??"",origin:process.env.QSTASH_URL,url:process.env.BALDBOSS_DEADLINE_URL??"",protectionHeader:process.env.BALDBOSS_CALLBACK_AUTOMATION_SECRET};}
export function nextTick(job:DeadlineJob,now:number):DeadlineJob|null{const start=job.tickAt??Math.floor(now/1000);const at=start+10;return at<job.deadline?{sessionId:job.sessionId,generation:job.generation,deadline:job.deadline,tickAt:at}:null;}

import {pitchWarningAt} from "@/modules/sessions/pitch-boundary";
// Calculate a single actual stage boundary; the separately published absolute job is never replaced.
export function stageBoundaryJob(s:{id:string;contextState:unknown;configSnapshot:unknown;budgetPool:string;status:string;currentStage:string;processingState:string;stageDeadlineAt:Date|null;processingDeadlineAt:Date|null;expiresAt:Date}):DeadlineJob|null{
 if(!isLiveNapster(s))return null;
 const smoke=(s.configSnapshot as {supervisedMode?:string}).supervisedMode==="smoke";
 if(s.status!=="active"&&!(smoke&&s.status==="pending"))return null;
 const live=z.object({generation:z.uuid(),deadline:z.number().int().positive()}).parse((s.contextState as {live?:unknown}).live);
 if(smoke){const timing=meetingTiming(s.contextState);const at=clockPolicy(s.configSnapshot)&&timing?Math.ceil(Date.parse(timing.activeDeadlineAt??timing.setupDeadlineAt)/1000):live.deadline-15;return deadlineJob.parse({sessionId:s.id,generation:live.generation,deadline:live.deadline,tickAt:at});}
 const reserve=z.object({reservationPolicy:z.object({finalizationReserveSeconds:z.number().int().positive()})}).parse(s.configSnapshot).reservationPolicy.finalizationReserveSeconds;
 const reserveAt=activeLimit(s).getTime()-reserve*1000;
 const processing=s.processingState==="initial_assessment"||s.processingState==="final_assessment";
 const capture=s.contextState as {pitchCapturePending?:boolean;pitchCaptureDeadlineAt?:string;extensionDecision?:{state?:string;warningDeadline?:string};stageTargetAt?:string;pitchBoundaryChecked?:string;pitchBoundaryPendingAt?:string};const policy=(s.configSnapshot as {meetingPolicy?:{optionalTimeStrategy?:string;pitchWarningSeconds:number}}).meetingPolicy;const warningAt=s.currentStage==="pitch"&&!processing&&!capture.extensionDecision&&policy?.optionalTimeStrategy&&capture.stageTargetAt&&capture.pitchBoundaryChecked!==capture.stageTargetAt&&capture.pitchBoundaryPendingAt!==capture.stageTargetAt&&s.stageDeadlineAt?new Date(pitchWarningAt(Date.parse(capture.stageTargetAt),s.stageDeadlineAt.getTime(),policy.pitchWarningSeconds)):null;const at=s.processingState==="initial_assessment"&&capture.pitchCapturePending&&capture.pitchCaptureDeadlineAt?new Date(capture.pitchCaptureDeadlineAt):processing?s.processingDeadlineAt:s.currentStage==="pitch"&&capture.extensionDecision?.state==="reserved"&&capture.extensionDecision.warningDeadline?new Date(capture.extensionDecision.warningDeadline):warningAt??s.stageDeadlineAt;
 if(!at)throw Error("Missing stage boundary");
 const capped=s.processingState==="initial_assessment"||!processing&&(s.currentStage==="pitch"||s.currentStage==="improvement")?Math.min(at.getTime(),reserveAt):at.getTime();
 const tickAt=Math.ceil(capped/1000);
 if(tickAt>=live.deadline)return null;
 return deadlineJob.parse({sessionId:s.id,generation:live.generation,deadline:live.deadline,tickAt});
}

// Conservative lifetime allocation until the actual account reset window is established.
// Six normal boundaries (including absolute stop), up to configured extensions, and two recovery jobs.
// Each job may consume initial delivery plus three retries. Keep 50 messages outside admission.
export function schedulerAllowance(raw:string|undefined,admitted:number,extensions:number){
 const ceiling=raw===undefined?500:Number(raw);
 if(!Number.isSafeInteger(ceiling)||ceiling<50||ceiling>500||!Number.isSafeInteger(admitted)||admitted<0||!Number.isSafeInteger(extensions)||extensions<0||extensions>3)throw Error("Invalid scheduler allowance");
 const perSession=4*(6+3+2); // fixed worst case across policy changes, 44
 const remaining=Math.max(0,ceiling-50-admitted*perSession);
 return {ceiling,perSession,remaining,canAdmit:remaining>=perSession,expectedJobs:6+extensions};
}

// Pending readiness publishes its own active stop before activation. It is not a stage tick.
// Reuse the same predicate for publish and cancellation so active protection survives stage changes.
export function currentSchedulerTick(s:Parameters<typeof stageBoundaryJob>[0],job:DeadlineJob):boolean{
 if(job.tickAt===undefined||job.sessionId!==s.id||!isLiveNapster(s))return false;
 const ctx=s.contextState as {live?:{generation:string;deadline:number;phase?:string;scheduleId?:string};readyClaim?:string;readyStageDeadlineAt?:string};
 if(!ctx.live||ctx.live.generation!==job.generation||ctx.live.deadline!==job.deadline)return false;
 const clock=clockPolicy(s.configSnapshot),timing=meetingTiming(s.contextState);
 if(clock&&timing){
  if(s.status==="pending"){
   if(job.tickAt===Math.ceil(Date.parse(timing.setupDeadlineAt)/1000))return true;
   if(ctx.live.phase!=="bound"||!ctx.live.scheduleId||typeof ctx.readyClaim!=="string"||!Number.isFinite(Date.parse(ctx.readyClaim)))return false;
   try{const proposed=activateClock(timing,clock,new Date(ctx.readyClaim),s.expiresAt);if(job.tickAt===Math.ceil(Date.parse(proposed.activeDeadlineAt!)/1000))return true;const stageAt=Date.parse(ctx.readyStageDeadlineAt??"");if(!Number.isFinite(stageAt)||stageAt<=Date.parse(ctx.readyClaim)||stageAt>Date.parse(proposed.activeDeadlineAt!))return false;return stageBoundaryJob({...s,status:"active",stageDeadlineAt:new Date(stageAt),contextState:{...ctx,meetingTiming:proposed}})?.tickAt===job.tickAt;}catch{return false;}
  }
  if(s.status==="active"&&timing.activeDeadlineAt&&job.tickAt===Math.ceil(Date.parse(timing.activeDeadlineAt)/1000))return true;
 }
 return stageBoundaryJob(s)?.tickAt===job.tickAt;
}
