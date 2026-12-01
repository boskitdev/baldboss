import {finalizedAssessmentCanAdvance} from "./assessment-transition";
import {trialHoldDeadline} from "./timing-trial";
import {captureNotBefore,continuationMs} from "./turn-taking";
import {publicReleaseReady,isLiveNapster} from "./public-execution";
import {pitchCaptureAllowance,extensionTiming,pitchTailSeconds,pinnedSpeechGrace,protectedSpeechDeadline,pinnedChallengeReserve,extendedPitchBoundary} from "./duration-policy";
import "server-only";
import {and,eq,asc,desc,sql} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {sessions,sessionEvents,sessionMessages,proposalRevisions,assessments,contributions,researchFindings,evaluationReports,users,appConfig} from "@/integrations/database/schema";
import {proposalSchema,applyAcceptedChanges,runtimeRubricSchema} from "@/modules/evaluation/engine";
import {endingPolicy} from "@/config/ending-policy";
import {readEndingState,conclusionState,conclusionDeadline,nextDecision,challengeAvailable,spentChallenge,challengeRequestSchema,type EndingState} from "./ending-state";
import {stageOptionalActionAllowed} from "@/config/stage-plan";
import {runtimeStageActions} from "./runtime-actions";
import {planExtensionDecision,decisionWindow,type ExtensionDecision,type WarningObservation} from "./compact-policy";
import {pitchCaptureAuthorized,pitchWarningAt,type PitchCaptureSource,type ExtensionRejection} from "./pitch-boundary";
import {contextChecklist} from "./context-checklist";
import {hasProposalContent,isPitchRecoveryTurn} from "./pitch-recovery";
import type {VoiceDraftDecision} from "./voice-draft-policy";
import {schedulerLedger} from "@/integrations/scheduler/accounting";
import {activeLimit} from "./meeting-clock";
import {isSmoke,supervisedAccess,supervisedSnapshotAllowed} from "./controlled-policy";
import {stageBoundaryJob} from "@/integrations/scheduler/qstash";
import {publishAccounted,recoverStagePublication} from "@/integrations/scheduler/accounting.server";
import {normalizeResearch} from "@/integrations/napster/contracts";
import {researchCheckpoint,finalizeResearchCheckpoint,evaluateCheckpoint,checkpointPolicy,type CheckpointAttempt} from "./research-checkpoint";
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];type Session=typeof sessions.$inferSelect;
const keySchema=z.string().min(1).max(128);
const policySchema=z.object({pitchSeconds:z.number().int().positive(),improvementSeconds:z.number().int().positive(),verdictSeconds:z.number().int().positive(),assessmentHardTimeoutSeconds:z.number().int().positive(),pitchExtensionSeconds:z.number().int().positive(),pitchMaxExtensions:z.number().int().min(0).max(3),pitchWarningSeconds:z.number().int().positive().default(10),assessmentTargetSeconds:z.number().int().positive().default(15),optionalTimeStrategy:z.enum(["flexible","protected_extension_challenge"]).optional(),pitchCaptureSeconds:z.number().int().min(15).max(60).optional(),extensionOfferSeconds:z.number().int().min(10).max(30).optional(),extensionDecisionSeconds:z.number().int().min(10).max(30).optional(),endingPolicy:z.custom<import("./duration-policy").Policy["endingPolicy"]>().optional()});
function snapshot(s:Session){return z.object({rubric:runtimeRubricSchema,meetingPolicy:policySchema,reservationPolicy:z.object({finalizationReserveSeconds:z.number().int().positive()}),providerMode:z.enum(["isolated-test","napster"])}).parse(s.configSnapshot);}
// Reuse the existing provider read and settlement path at live stage mutations only.
async function requireLiveStage(owner:string,id:string){
 const prior=await withDatabase(async db=>{const [s]=await db.select().from(sessions).where(and(eq(sessions.id,id),eq(sessions.userId,owner)));return s;});
 if(prior?.status==="active"&&isLiveNapster(prior)){const {verifyLiveStageProvider}=await import("./connection.server");if(!await verifyLiveStageProvider(prior))throw Error("Provider closed; meeting ended");}
}
async function locked(tx:Tx,owner:string,id:string,version:number|undefined,key:string){
 keySchema.parse(key);z.uuid().parse(owner);z.uuid().parse(id);
 const [u]=await tx.select().from(users).where(eq(users.id,owner)).for("update");if(u?.status!=="active")throw Error("Account unavailable");
 const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,id),eq(sessions.userId,owner))).for("update");if(!s)throw Error("Session unavailable");
 const [event]=await tx.select().from(sessionEvents).where(and(eq(sessionEvents.sessionId,id),eq(sessionEvents.idempotencyKey,key)));
 if(event)throw Error("Operation already applied");
 if(version!==undefined&&s.rowVersion!==version||s.status!=="active"||s.providerClosedAt||activeLimit(s)<=new Date())throw Error("Session unavailable or stale");
 return s;
}
// A completed decision is replayable by its original decision identity, not a new request UUID.
async function decisionReplay(tx:Tx,owner:string,id:string,decisionId:string,action:"accept"|"decline"|"challenge"|"warning"){
 z.string().min(1).max(100).parse(decisionId);
 const [u]=await tx.select().from(users).where(eq(users.id,owner)).for("update");if(u?.status!=="active")throw Error("Account unavailable");
 const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,id),eq(sessions.userId,owner))).for("update");if(!s)throw Error("Session unavailable");
 const events=await tx.select({type:sessionEvents.eventType,payload:sessionEvents.payload}).from(sessionEvents).where(and(eq(sessionEvents.sessionId,id),sql`${sessionEvents.payload}->>'decisionId' = ${decisionId}`));
 const accepted=events.some(e=>e.type==="pitch_extended"),declined=events.some(e=>e.type==="processing_started"&&(e.payload as {source?:string}).source==="extension_declined"),closed=events.some(e=>e.type==="processing_started"),challenged=events.some(e=>e.type==="verdict_challenge_accepted"),warned=events.some(e=>e.type==="pitch_extension_decision_ready");
 if(action==="warning"&&(warned||accepted||closed)||action==="accept"&&accepted||action==="decline"&&declined||action==="challenge"&&challenged)return s;
 if((action==="accept"||action==="decline")&&(accepted||closed))throw Error("Conflicting time decision");
 return null;
}
async function event(tx:Tx,s:Session,key:string,type:string,patch:Partial<typeof sessions.$inferInsert>,payload:Record<string,unknown>={}){
 const now=new Date();await tx.insert(sessionEvents).values({sessionId:s.id,sequence:s.nextTimelineSequence,eventType:type,stage:patch.currentStage??s.currentStage,processingState:patch.processingState??s.processingState,payload,idempotencyKey:key,occurredAt:now});
 const [r]=await tx.update(sessions).set({...patch,rowVersion:s.rowVersion+1,nextTimelineSequence:s.nextTimelineSequence+1n,updatedAt:now}).where(eq(sessions.id,s.id)).returning();return r;
}
function deadline(s:Session,seconds:number,keepReserve=false){const cap=activeLimit(s).getTime()-(keepReserve?snapshot(s).reservationPolicy.finalizationReserveSeconds*1000:0);return new Date(Math.min(cap,Date.now()+seconds*1000));}
// Every stage uses one accounted job. Recover an ambiguous ACK only by its exact label; never blindly publish a second job.
async function protectStage(result:Session,owner:string){
 const job=stageBoundaryJob(result);if(!job)return result;
 try{await publishAccounted(job);}catch(error){
  if(isLiveNapster(result)){
   const recovered=await recoverStagePublication(job).catch(()=>false);if(recovered)return result;
   const {endControlledSession}=await import("./connection.server");
   console.warn("BALDBOSS_STAGE_PROTECTION_FAILED",JSON.stringify({sessionId:result.id,stage:result.currentStage,processing:result.processingState,tickAt:job.tickAt}));
   try{await endControlledSession(result.id,"stage_schedule_failed",owner,undefined,job);}catch{/* independent active and outer watchdogs retain exposure */}
  }throw error;
 }return result;
}
function idle(s:Session,stage:"pitch"|"improvement"|"verdict"){if(s.currentStage!==stage||s.processingState!=="idle")throw Error("Illegal stage transition");}
function withinStage(s:Session){if(!s.stageDeadlineAt||s.stageDeadlineAt<=new Date())throw Error("Stage deadline elapsed");}
export async function activateIsolatedFixture(owner:string,id:string){
 if(process.env.VERCEL_ENV!=="preview"||process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||process.env.BALDBOSS_RUN_DB_TESTS!=="1")throw Error("Isolated test required");
 return withDatabase(db=>db.transaction(async tx=>{const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,id),eq(sessions.userId,owner))).for("update");if(!s||s.status!=="pending"||snapshot(s).providerMode!=="isolated-test")throw Error("Fixture unavailable");return event(tx,s,"fixture-activate","stage_entered",{status:"active",startedAt:new Date(),stageDeadlineAt:deadline(s,snapshot(s).meetingPolicy.pitchSeconds)});}));
}
async function gateResearch(tx:Tx,s:Session,_key:string,options:{request:boolean;forceBoundary?:boolean;candidate?:unknown}){
 const p=checkpointPolicy(s.configSnapshot,s.currentStage);if(!p||p.requirement!=="required")return null;
 const findings=await tx.select({stage:researchFindings.stage,sourceUrl:researchFindings.sourceUrl,relatedRubricItemIds:researchFindings.relatedRubricItemIds}).from(researchFindings).where(eq(researchFindings.sessionId,s.id));const changed=s.currentStage==="improvement"&&(await tx.select({id:contributions.id}).from(contributions).where(and(eq(contributions.sessionId,s.id),eq(contributions.status,"accepted"))).limit(1)).length>0;
 const now=Date.now(),hard=options.forceBoundary?now:Math.min(s.stageDeadlineAt?.getTime()??now,activeLimit(s).getTime()-snapshot(s).reservationPolicy.finalizationReserveSeconds*1000);
 const gate=evaluateCheckpoint({snapshot:s.configSnapshot,stage:s.currentStage,context:s.contextState,findings,changed,now,hard,request:options.request});if(!gate.checkpoint)return null;const c=s.contextState as {researchAttempts?:Record<string,CheckpointAttempt>};return {action:gate.action,context:{...c,researchAttempts:{...c.researchAttempts,[s.currentStage]:gate.checkpoint},...(options.candidate?{pitchCandidate:options.candidate}:{}),researchFailureStop:gate.action==="stop",researchCheckpoint:{state:gate.checkpoint.state==="timeout"?"unavailable":gate.checkpoint.state,updatedAt:new Date().toISOString(),criterionIds:p.rubricItemIds}}};
}
async function stopForResearch(s:Session,owner:string){if((s.contextState as {researchFailureStop?:boolean}).researchFailureStop){const {endControlledSession}=await import("./connection.server");await endControlledSession(s.id,"required_research_unavailable",owner);return true;}return false;}
export async function freezePitch(owner:string,id:string,version:number,key:string,proposal:unknown,watchdogFallback=false,recovery?:{source:string;privateCapture:boolean;turnCount:number}){
 await requireLiveStage(owner,id);
 const content=proposalSchema.parse(proposal);
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);if(isSmoke(s.configSnapshot))throw Error("Smoke test does not start evaluation");const capture=s.currentStage==="pitch"&&s.processingState==="initial_assessment"&&(s.contextState as {pitchCapturePending?:boolean}).pitchCapturePending===true;if((isLiveNapster(s)||snapshot(s).meetingPolicy.optionalTimeStrategy)&&!hasProposalContent(content))throw Error("Substantive proposal unavailable");if(!capture){idle(s,"pitch");if((s.contextState as {extensionDecision?:unknown}).extensionDecision)throw Error("Time decision pending");}else if(!s.processingDeadlineAt||s.processingDeadlineAt<=new Date()||!watchdogFallback&&Date.parse((s.contextState as {pitchCaptureDeadlineAt?:string}).pitchCaptureDeadlineAt??s.processingDeadlineAt.toISOString())<=Date.now())throw Error("Proposal capture expired");
 if(capture&&!watchdogFallback&&Date.parse((s.contextState as {pitchCaptureNotBeforeAt?:string}).pitchCaptureNotBeforeAt??"")>Date.now())throw Error("Pitch capture continuation window not ready");
 const gate=await gateResearch(tx,s,key,{request:!capture,forceBoundary:capture,candidate:content});if(gate&&gate.action!=="allow")return event(tx,s,key,"research_checkpoint_pending",{contextState:gate.context});
 const evidence=await tx.select({id:researchFindings.id}).from(researchFindings).where(eq(researchFindings.sessionId,id));
 await tx.insert(proposalRevisions).values({sessionId:id,revisionNo:0,kind:"original",content,summary:content.summary,frozenAt:new Date(),timelineCutoff:s.nextTimelineSequence-1n});
 return event(tx,s,key,capture?"proposal_frozen":"processing_started",{processingState:"initial_assessment",processingDeadlineAt:capture?s.processingDeadlineAt:deadline(s,snapshot(s).meetingPolicy.assessmentHardTimeoutSeconds),contextState:{...s.contextState as object,...gate?.context,pitchCapturePending:false,extensionDecision:null,...(recovery?{pitchRecovery:{source:recovery.source,privateCapture:recovery.privateCapture,turnCount:recovery.turnCount}}:{}),researchCheckpoint:gate?.context.researchCheckpoint??finalizeResearchCheckpoint(researchCheckpoint((s.contextState as {researchCheckpoint?:unknown}).researchCheckpoint,!!(s.configSnapshot as {boss?:{research?:{enabled?:boolean}}}).boss?.research?.enabled),evidence.length),assessmentEvidenceIds:evidence.map(e=>e.id)}},{source:recovery?.source??(capture?"captured_proposal":"manual_proposal_submission")});
 }));
 if(await stopForResearch(result,owner))return result;
 return result.processingState==="idle"?result:protectStage(result,owner);
}
export async function enterImprovement(owner:string,id:string,version:number,key:string){
 await requireLiveStage(owner,id);
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);if(s.currentStage!=="pitch"||s.processingState!=="initial_assessment")throw Error("Illegal stage");
 const [a]=await tx.select().from(assessments).where(and(eq(assessments.sessionId,id),eq(assessments.phase,"initial")));if(!finalizedAssessmentCanAdvance(a))throw Error("Finalized initial assessment required");const [original]=await tx.select().from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,id),eq(proposalRevisions.revisionNo,0)));if(!original||original.id!==a.proposalRevisionId||!proposalSchema.safeParse(original.content).success)throw Error("Valid frozen original required");
 const p=snapshot(s),grace=pinnedSpeechGrace(s.configSnapshot),now=Date.now(),mandatory=p.reservationPolicy.finalizationReserveSeconds+p.meetingPolicy.verdictSeconds+p.meetingPolicy.assessmentHardTimeoutSeconds+(endingPolicy(s.configSnapshot)?.decisionSeconds??0)+grace;
 const turnGrace=(s.configSnapshot as {timingTrial?:string}).timingTrial==="bounded-turn-v2"?30:grace;
 const until=turnGrace?protectedSpeechDeadline(now,p.meetingPolicy.improvementSeconds,turnGrace,activeLimit(s).getTime(),mandatory):deadline(s,p.meetingPolicy.improvementSeconds,true).getTime();
 if(until<=now)throw Error("No protected improvement window");
 return event(tx,s,key,"stage_entered",{currentStage:"improvement",processingState:"idle",processingDeadlineAt:null,stageDeadlineAt:new Date(until),contextState:{...s.contextState as object,stageTargetAt:new Date(Math.min(until,now+p.meetingPolicy.improvementSeconds*1000)).toISOString()}} );
 }));
 return protectStage(result,owner);
}
export async function proposeChange(owner:string,id:string,version:number,key:string,input:unknown){
 const v=z.object({fieldKey:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).refine(k=>!["__proto__","constructor","prototype"].includes(k)),beforeValue:z.string().max(16000).nullable(),afterValue:z.string().min(1).max(16000),origin:z.enum(["user","boss","collaborative","research"]),kind:z.enum(["revision","late_clarification","research_correction"]),rubricItemIds:z.array(z.uuid()).max(100)}).strict().parse(input);
 return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"improvement");withinStage(s);
 if(v.rubricItemIds.some(i=>!snapshot(s).rubric.items.some(r=>r.id===i)))throw Error("Foreign rubric item");
 const [original]=await tx.select().from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,id),eq(proposalRevisions.revisionNo,0)));if(!original)throw Error("Original unavailable");const accepted=await tx.select({id:contributions.id,fieldKey:contributions.fieldKey,beforeValue:sql<string>`${contributions.beforeValue}::text`,afterValue:sql<string>`${contributions.afterValue}::text`}).from(contributions).where(and(eq(contributions.sessionId,id),eq(contributions.status,"accepted"))).orderBy(asc(contributions.resolvedAt),asc(contributions.id));const content=applyAcceptedChanges(proposalSchema.parse(original.content),accepted.map(c=>({...c,beforeValue:c.beforeValue===null?null:JSON.parse(c.beforeValue),afterValue:c.afterValue===null?null:JSON.parse(c.afterValue)}))); const current=v.fieldKey==="summary"?content.summary:(Object.hasOwn(content.fields,v.fieldKey)?content.fields[v.fieldKey]:null);if(current!==v.beforeValue||v.beforeValue===v.afterValue)throw Error("Contribution base is stale or unchanged");const pending=await tx.select({id:contributions.id}).from(contributions).where(and(eq(contributions.sessionId,id),eq(contributions.fieldKey,v.fieldKey),eq(contributions.status,"proposed"))).limit(1);if(pending.length)throw Error("Existing change awaiting decision");
 const [c]=await tx.insert(contributions).values({sessionId:id,fieldKey:v.fieldKey,beforeValue:v.beforeValue,afterValue:v.afterValue,origin:v.origin,kind:v.kind,affectedRubricItemIds:v.rubricItemIds,initiatedBy:v.origin==="user"?"user":"boss",idempotencyKey:key}).returning();
 const updated=await event(tx,s,key,"contribution_proposed",{}, {contributionId:c.id});return {contribution:c,session:updated};
 }));
}
// Explicit owner action or narrowly delegated, reversible plan decision from an authenticated provider callback.
export async function resolveUserChange(owner:string,id:string,version:number,key:string,contributionId:string,decision:"accepted"|"rejected",voice?:VoiceDraftDecision){
 z.uuid().parse(contributionId);z.enum(["accepted","rejected"]).parse(decision);
 return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"improvement");withinStage(s);
 if(voice){const policy=(s.configSnapshot as {meetingPolicy?:{allowVoiceDraftChanges?:boolean}}).meetingPolicy;const ctx=s.contextState as {live?:{generation?:string}};const [pending]=await tx.select({field:contributions.fieldKey}).from(contributions).where(and(eq(contributions.id,contributionId),eq(contributions.sessionId,id),eq(contributions.status,"proposed")));if(snapshot(s).providerMode!=="napster"||policy?.allowVoiceDraftChanges!==true||!ctx.live?.generation||!pending?.field.startsWith("plan_"))throw Error("Voice draft decision not authorized");}
 if(decision==="accepted"){const [proposal]=await tx.select({fieldKey:contributions.fieldKey,beforeValue:sql<string|null>`${contributions.beforeValue}::text`}).from(contributions).where(and(eq(contributions.id,contributionId),eq(contributions.sessionId,id),eq(contributions.status,"proposed")));if(!proposal)throw Error("Contribution unavailable");const [original]=await tx.select().from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,id),eq(proposalRevisions.revisionNo,0)));if(!original)throw Error("Original unavailable");const accepted=await tx.select({id:contributions.id,fieldKey:contributions.fieldKey,beforeValue:sql<string>`${contributions.beforeValue}::text`,afterValue:sql<string>`${contributions.afterValue}::text`}).from(contributions).where(and(eq(contributions.sessionId,id),eq(contributions.status,"accepted"))).orderBy(asc(contributions.resolvedAt),asc(contributions.id));const content=applyAcceptedChanges(proposalSchema.parse(original.content),accepted.map(c=>({...c,beforeValue:c.beforeValue===null?null:JSON.parse(c.beforeValue),afterValue:c.afterValue===null?null:JSON.parse(c.afterValue)})));const current=proposal.fieldKey==="summary"?content.summary:(Object.hasOwn(content.fields,proposal.fieldKey)?content.fields[proposal.fieldKey]:null);const before=proposal.beforeValue===null?null:JSON.parse(proposal.beforeValue);if(current!==before)throw Error("Contribution base is stale");}
 const [c]=await tx.update(contributions).set({status:decision,resolvedAt:new Date()}).where(and(eq(contributions.id,contributionId),eq(contributions.sessionId,id),eq(contributions.status,"proposed"))).returning();if(!c)throw Error("Contribution unavailable");
 return event(tx,s,key,"contribution_"+decision,{}, {contributionId:c.id,confirmedBy:voice?.source??"user",...(voice?{voiceDecision:{...voice,generation:(s.contextState as {live?:{generation?:string}}).live?.generation,proposalVersion:version}}:{})});
 }));
}
// Undo only a still-reversible accepted plan with no dependent mutation of the same field.
export async function undoDraftChange(owner:string,id:string,version:number,key:string,contributionId:string){
 return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"improvement");withinStage(s);
 const [c]=await tx.select().from(contributions).where(and(eq(contributions.id,z.uuid().parse(contributionId)),eq(contributions.sessionId,id),eq(contributions.status,"accepted")));
 if(!c||!c.fieldKey.startsWith("plan_")||c.appliedRevisionId)throw Error("Plan is no longer reversible");
 const siblings=await tx.select().from(contributions).where(and(eq(contributions.sessionId,id),eq(contributions.fieldKey,c.fieldKey)));
 if(siblings.some(x=>x.id!==c.id&&(x.status==="proposed"||x.status==="accepted"&&(x.resolvedAt?.getTime()??0)>=(c.resolvedAt?.getTime()??0))))throw Error("A dependent change exists");
 await tx.update(contributions).set({status:"rejected",resolvedAt:new Date()}).where(eq(contributions.id,c.id));
 return event(tx,s,key,"contribution_undone",{}, {contributionId:c.id,confirmedBy:"user"});
 }));
}
export async function freezeRevision(owner:string,id:string,version:number,key:string){
 await requireLiveStage(owner,id);
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"improvement");
 const [original]=await tx.select().from(proposalRevisions).where(and(eq(proposalRevisions.sessionId,id),eq(proposalRevisions.revisionNo,0)));if(!original)throw Error("Original unavailable");
 const accepted=await tx.select({id:contributions.id,fieldKey:contributions.fieldKey,beforeValue:sql<string>`${contributions.beforeValue}::text`,afterValue:sql<string>`${contributions.afterValue}::text`}).from(contributions).where(and(eq(contributions.sessionId,id),eq(contributions.status,"accepted"))).orderBy(asc(contributions.resolvedAt),asc(contributions.id));
 const content=applyAcceptedChanges(proposalSchema.parse(original.content),accepted.map(c=>({...c,beforeValue:c.beforeValue===null?null:JSON.parse(c.beforeValue),afterValue:c.afterValue===null?null:JSON.parse(c.afterValue)})));
 const gate=await gateResearch(tx,s,key,{request:true});if(gate&&gate.action!=="allow")return event(tx,s,key,"research_checkpoint_pending",{contextState:gate.context});
 const [r]=await tx.insert(proposalRevisions).values({sessionId:id,revisionNo:1,kind:"revised",content,summary:content.summary,frozenAt:new Date(),timelineCutoff:s.nextTimelineSequence-1n}).returning();
 for(const c of accepted)await tx.update(contributions).set({appliedRevisionId:r.id}).where(eq(contributions.id,c.id));
 const evidence=await tx.select({id:researchFindings.id}).from(researchFindings).where(eq(researchFindings.sessionId,id));
 return event(tx,s,key,"processing_started",{processingState:"final_assessment",processingDeadlineAt:deadline(s,snapshot(s).meetingPolicy.assessmentHardTimeoutSeconds),contextState:{...s.contextState as object,...gate?.context,researchCheckpoint:gate?.context.researchCheckpoint??finalizeResearchCheckpoint(researchCheckpoint((s.contextState as {researchCheckpoint?:unknown}).researchCheckpoint,!!(s.configSnapshot as {boss?:{research?:{enabled?:boolean}}}).boss?.research?.enabled),evidence.length),assessmentEvidenceIds:evidence.map(e=>e.id)}});
 }));
 if(await stopForResearch(result,owner))return result;
 return result.processingState==="idle"?result:protectStage(result,owner);
}
export async function recordResearch(owner:string,id:string,version:number,key:string,input:unknown){
 const v=normalizeResearch(input);
 return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);const capture=s.currentStage==="pitch"&&s.processingState==="initial_assessment"&&(s.contextState as {pitchCapturePending?:boolean}).pitchCapturePending===true;const challenge=readEndingState(s.contextState),challengeResearch=s.currentStage==="verdict"&&s.processingState==="idle"&&challenge?.phase==="challenge"&&endingPolicy(s.configSnapshot)?.allowResearch===true&&(s.configSnapshot as {boss?:{research?:{enabled?:boolean}}}).boss?.research?.enabled===true;
 if(snapshot(s).providerMode==="napster"&&!runtimeStageActions(s.configSnapshot,s.currentStage,s.processingState,s.contextState).includes("record_evidence"))throw Error("Research not allowed in current phase");
 if(!challengeResearch&&(s.currentStage==="verdict"||s.processingState!=="idle"&&!capture||!stageOptionalActionAllowed(s.configSnapshot,s.currentStage,s.processingState,"record_evidence",capture)))throw Error("Research not allowed");if(capture){const cutoff=Date.parse((s.contextState as {pitchCaptureDeadlineAt?:string}).pitchCaptureDeadlineAt??"");if(!Number.isFinite(cutoff)||cutoff<=Date.now())throw Error("Research cutoff elapsed");}else withinStage(s);
 const checkpointAttempt=(s.contextState as {researchAttempts?:Record<string,CheckpointAttempt>}).researchAttempts?.[s.currentStage];if(checkpointAttempt&&Date.now()>=checkpointAttempt.deadline)throw Error("Research checkpoint deadline elapsed");
 const related=[...new Set(v.rubricItemIds??[])];if(related.some(item=>!snapshot(s).rubric.items.some(i=>i.id===item)))throw Error("Unknown evidence criterion");
 const priorFindings=await tx.select().from(researchFindings).where(eq(researchFindings.sessionId,id));const duplicate=priorFindings.find(f=>f.stage===s.currentStage&&f.sourceUrl===v.sourceUrl&&f.claim===v.claim&&JSON.stringify(f.relatedRubricItemIds)===JSON.stringify(related));if(duplicate)return event(tx,s,key,"research_duplicate",{},{findingId:duplicate.id});
 const [r]=await tx.insert(researchFindings).values({sessionId:id,stage:s.currentStage,relatedRubricItemIds:related,claim:v.claim,summary:v.summary,sourceUrl:v.sourceUrl,sourceTitle:v.sourceTitle,retrievedAt:v.retrievedAt?new Date(v.retrievedAt):null,providerReference:v.providerReference,verificationStatus:v.verificationStatus,idempotencyKey:key}).returning();
 const checkpoint=researchCheckpoint((s.contextState as {researchCheckpoint?:unknown}).researchCheckpoint);return event(tx,s,key,"research_completed",{contextState:{...s.contextState as object,researchCheckpoint:{...checkpoint,state:v.sourceUrl?"source_reported":"finding_without_source",criterionIds:related,updatedAt:new Date().toISOString()}}}, {findingId:r.id});
 }));
}
// This internal function requires a trusted, already verified origin stage and connection binding. No HTTP tool endpoint exposes it.
export async function appendFinalTranscript(owner:string,id:string,version:number,key:string,originConnectionId:string,input:unknown){
 const v=z.object({speaker:z.enum(["user","boss"]),stage:z.enum(["pitch","improvement","verdict"]),content:z.string().min(1).max(16000),providerEventId:z.string().min(1).max(200),interrupted:z.boolean(),lateArrival:z.boolean()}).strict().parse(input);
 return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);if(!s.providerConnectionId||s.providerConnectionId!==originConnectionId)throw Error("Untrusted provider binding");
 const [prior]=await tx.select().from(sessionMessages).where(and(eq(sessionMessages.sessionId,id),eq(sessionMessages.providerEventId,v.providerEventId)));if(prior)throw Error("Duplicate event");
 const [priorEvent]=await tx.select().from(sessionEvents).where(and(eq(sessionEvents.sessionId,id),eq(sessionEvents.providerEventId,v.providerEventId)));if(priorEvent)throw Error("Duplicate event");
 if(v.stage!==s.currentStage&&!v.lateArrival)throw Error("Unverified stage");
 await tx.insert(sessionMessages).values({...v,sessionId:id,sequence:s.nextTimelineSequence});
 const [updated]=await tx.update(sessions).set({nextTimelineSequence:s.nextTimelineSequence+1n,rowVersion:s.rowVersion+1}).where(eq(sessions.id,id)).returning();return updated;
 }));
}
export async function enterVerdict(owner:string,id:string,version:number,key:string){
 await requireLiveStage(owner,id);
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);
 if(s.currentStage!=="improvement"||s.processingState!=="final_assessment")throw Error("Illegal stage");
 const [report]=await tx.select().from(evaluationReports).where(eq(evaluationReports.sessionId,id));
 const policy=endingPolicy(s.configSnapshot);
 if(!policy){if(!report)throw Error("Report must be finalized");return event(tx,s,key,"stage_entered",{currentStage:"verdict",processingState:"idle",processingDeadlineAt:null,stageDeadlineAt:deadline(s,snapshot(s).meetingPolicy.verdictSeconds)});}
 const [final]=await tx.select().from(assessments).where(and(eq(assessments.sessionId,id),eq(assessments.phase,"final"))).orderBy(desc(assessments.revisionNo)).limit(1);if(!final?.finalizedAt)throw Error("Final assessment required");
 // Existing immutable publications keep their original ending semantics and are never superseded.
 if(report)return event(tx,s,key,"stage_entered",{currentStage:"verdict",processingState:"idle",processingDeadlineAt:null,stageDeadlineAt:deadline(s,snapshot(s).meetingPolicy.verdictSeconds)});
 const now=Date.now(),until=conclusionDeadline(now,activeLimit(s).getTime(),snapshot(s).reservationPolicy.finalizationReserveSeconds,policy.decisionSeconds);
 if(until<=now)throw Error("No protected verdict window");
 const ending=conclusionState(key,now,until);
 return event(tx,s,key,"stage_entered",{currentStage:"verdict",processingState:"idle",processingDeadlineAt:null,stageDeadlineAt:new Date(until),contextState:{...s.contextState as object,ending,stageTargetAt:new Date(Math.min(until,now+snapshot(s).meetingPolicy.verdictSeconds*1000)).toISOString()}});
 }));
 return protectStage(result,owner);
}
export async function markEnding(owner:string,id:string,version:number,key:string){return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);return event(tx,s,key,"session_ending",{status:"ending",processingState:"finalizing",terminationReason:"user_requested"});}));}

export async function updateContext(owner:string,id:string,version:number,key:string,fieldKey:string,value:string,contextStatus:"missing"|"collected"|"researching"|"unknown"|"not_applicable"="collected"){
 const valid=z.string().trim().min(1).max(16000).parse(value);
 return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);if(s.processingState!=="idle"||s.currentStage==="verdict")throw Error("Context update unavailable");if(snapshot(s).providerMode==="napster"){const allowed=runtimeStageActions(s.configSnapshot,s.currentStage,s.processingState,s.contextState);if(!allowed.includes("update_context")||contextStatus==="researching"&&!allowed.includes("record_evidence"))throw Error("Context update unavailable");}withinStage(s);
 const rubric=snapshot(s).rubric,known=rubric.items.flatMap(i=>z.array(z.object({key:z.string()})).parse(i.requiredContext).map(c=>i.id+":"+c.key));if(!known.includes(fieldKey))throw Error("Unknown context field");
 const context=z.object({collected:z.record(z.string(),z.string()).optional(),contextStatuses:z.record(z.string(),z.object({state:z.enum(["missing","collected","researching","unknown","not_applicable"]),note:z.string()})).optional()}).passthrough().parse(s.contextState);
 const collected={...context.collected};if(contextStatus==="collected")collected[fieldKey]=valid;else delete collected[fieldKey];
 const checkpoint=researchCheckpoint((s.contextState as {researchCheckpoint?:unknown}).researchCheckpoint);const researchUpdate=contextStatus==="researching"?{researchCheckpoint:{...checkpoint,state:"requested",query:valid.slice(0,500),criterionIds:[fieldKey.split(":")[0]],updatedAt:new Date().toISOString()}}:{};return event(tx,s,key,"context_updated",{contextState:{...context,...researchUpdate,collected,contextStatuses:{...context.contextStatuses,[fieldKey]:{state:contextStatus,note:valid}}}},{fieldKey,state:contextStatus});
 }));
}
// One server-owned boundary decision; a reservation is not user consent or spoken delivery.
function pitchFacts(s:Session){const c=s.contextState as {pitchCandidate?:unknown;pitchObservations?:{text:string}[]};const candidate=proposalSchema.safeParse(c.pitchCandidate);return !!(candidate.success&&hasProposalContent(candidate.data)||s.initialBrief&&isPitchRecoveryTurn(s.initialBrief)||c.pitchObservations?.some(x=>isPitchRecoveryTurn(x.text))||contextChecklist(snapshot(s).rubric,s.contextState).some(x=>x.state==="collected"&&!!x.note&&isPitchRecoveryTurn(x.note)));}
export async function markPitchBoundaryPending(owner:string,id:string,version:number,key:string,target:string){
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"pitch");withinStage(s);const c=s.contextState as {stageTargetAt?:string;pitchBoundaryPendingAt?:string;extensionDecision?:unknown};if(c.stageTargetAt!==target||c.extensionDecision)throw Error("Stale pitch boundary");if(c.pitchBoundaryPendingAt===target)return s;return event(tx,s,key,"pitch_boundary_pending",{contextState:{...s.contextState as object,pitchBoundaryPendingAt:target}},{targetAt:target});}));return protectStage(result,owner);
}
export async function offerPitchExtension(owner:string,id:string,version:number,key:string,expectedTarget?:string){
 keySchema.parse(key);z.uuid().parse(owner);z.uuid().parse(id);if(expectedTarget!==undefined)z.iso.datetime().parse(expectedTarget);
 let replay=false;const result=await withDatabase(db=>db.transaction(async tx=>{
 // Reconcile the same protected boundary before rejecting the losing optimistic version.
 const [u]=await tx.select().from(users).where(eq(users.id,owner)).for("update");if(u?.status!=="active")throw Error("Account unavailable");
 const [current]=await tx.select().from(sessions).where(and(eq(sessions.id,id),eq(sessions.userId,owner))).for("update");if(!current)throw Error("Session unavailable");
 const c=current.contextState as {live?:{generation?:string};extensionDecision?:ExtensionDecision;stageTargetAt?:string;pitchBoundaryChecked?:string};
 if(current.status==="active"&&current.currentStage==="pitch"&&current.processingState==="idle"&&activeLimit(current)>new Date()&&current.stageDeadlineAt&&current.stageDeadlineAt>new Date()&&expectedTarget!==undefined&&c.stageTargetAt===expectedTarget&&c.pitchBoundaryChecked===expectedTarget&&(!c.extensionDecision||c.extensionDecision.generation===(c.live?.generation??"fixture"))){replay=true;return current;}
 if(expectedTarget!==undefined&&c.stageTargetAt!==expectedTarget)throw Error("Stale pitch boundary");
 const s=await locked(tx,owner,id,version,key);idle(s,"pitch");withinStage(s);
 const p=snapshot(s),ctx=s.contextState as {live?:{generation?:string};extensionDecision?:ExtensionDecision;stageTargetAt?:string;pitchBoundaryChecked?:string};
 if(ctx.extensionDecision){if(ctx.extensionDecision.generation!==(ctx.live?.generation??"fixture"))throw Error("Stale offer generation");replay=true;return s;}
 const target=Date.parse(ctx.stageTargetAt??"")||s.stageDeadlineAt!.getTime(),now=Date.now();
 if(now<pitchWarningAt(target,s.stageDeadlineAt!.getTime(),p.meetingPolicy.pitchWarningSeconds)-1500)throw Error("Pitch warning window not ready");
 if(ctx.stageTargetAt&&ctx.pitchBoundaryChecked===ctx.stageTargetAt){replay=true;return s;}
 const missing=contextChecklist(p.rubric,s.contextState).filter(x=>x.essential&&x.state!=="collected"&&x.state!=="not_applicable").map(x=>x.label).slice(0,20);
 const deny=(reason:ExtensionRejection)=>event(tx,s,key,"pitch_boundary_checked",{contextState:{...s.contextState as object,pitchBoundaryChecked:ctx.stageTargetAt??new Date(target).toISOString(),pitchBoundaryReason:reason}},{reason});
 if(isSmoke(s.configSnapshot)||!stageOptionalActionAllowed(s.configSnapshot,s.currentStage,s.processingState,"request_stage_extension"))return deny("extension_not_configured");
 if(pitchFacts(s)&&missing.length===0)return deny("context_complete");
 if(s.pitchExtensions>=p.meetingPolicy.pitchMaxExtensions)return deny("extension_limit_reached");
 if(p.providerMode==="napster"){
 if(!ctx.live?.generation)throw Error("Missing generation");const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global"));const [u]=await tx.select().from(users).where(eq(users.id,owner));
 if(!u||(s.budgetPool==="public"?!publicReleaseReady(g):!supervisedAccess(g?.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)||!supervisedSnapshotAllowed(s.configSnapshot,g?.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)))return deny("invalid_stage_or_stale_decision");
 if(u.reservedSeconds<s.reservedSeconds)return deny("insufficient_account_allowance");
 if(!g||(s.budgetPool==="reserve"?g.reserveReservedMicrousd:g.publicReservedMicrousd)<s.reservedCostMicrousd)return deny("financial_reservation_unavailable");
 const allocation=schedulerLedger(g.usagePolicy).allocations[s.id];if(!allocation||allocation.closed||allocation.unused<20)return deny("scheduler_capacity_unavailable");
 }
 const timing=extensionTiming(p.meetingPolicy),reserve=(p.providerMode==="napster"||p.meetingPolicy.optionalTimeStrategy)?pitchTailSeconds(p.meetingPolicy,p.reservationPolicy.finalizationReserveSeconds,pinnedSpeechGrace(s.configSnapshot),pinnedChallengeReserve(s.configSnapshot)):p.reservationPolicy.finalizationReserveSeconds+20+Math.min(p.meetingPolicy.assessmentHardTimeoutSeconds,15)*2;
 const plan=planExtensionDecision({now,stageTarget:target,stageDeadline:s.stageDeadlineAt!.getTime(),activeDeadline:activeLimit(s).getTime(),extensions:s.pitchExtensions,maxExtensions:p.meetingPolicy.pitchMaxExtensions,extensionSeconds:p.meetingPolicy.pitchExtensionSeconds,warningSeconds:p.meetingPolicy.pitchWarningSeconds,reserveSeconds:reserve+pinnedSpeechGrace(s.configSnapshot),...timing});
 if(!plan)return deny("insufficient_protected_time");
 const decision:ExtensionDecision={id:key,generation:ctx.live?.generation??"fixture",originalDeadline:s.stageDeadlineAt!.toISOString(),decisionDeadline:new Date(plan.decisionDeadline).toISOString(),nextDeadline:new Date(plan.nextDeadline).toISOString(),extensionSeconds:p.meetingPolicy.pitchExtensionSeconds,state:"reserved",warningDeadline:new Date(plan.warningDeadline).toISOString(),decisionSeconds:p.meetingPolicy.optionalTimeStrategy?timing.decisionSeconds:undefined,missingContext:missing};
 return event(tx,s,key,"pitch_extension_offered",{stageDeadlineAt:new Date(plan.decisionDeadline),contextState:{...s.contextState as object,extensionDecision:decision,pitchBoundaryChecked:ctx.stageTargetAt??new Date(target).toISOString(),pitchBoundaryReason:null}},{decisionId:decision.id,missingContextCount:missing.length,targetAt:ctx.stageTargetAt??new Date(target).toISOString()});
 }));return replay?result:protectStage(result,owner);
}
export async function acknowledgePitchWarning(owner:string,id:string,version:number,key:string,decisionId:string,observation:WarningObservation){
 let replay=false;const result=await withDatabase(db=>db.transaction(async tx=>{const prior=await decisionReplay(tx,owner,id,decisionId,"warning");if(prior){replay=true;return prior;}const s=await locked(tx,owner,id,undefined,key);idle(s,"pitch");withinStage(s);const ctx=s.contextState as {extensionDecision?:ExtensionDecision;live?:{generation?:string}};const d=ctx.extensionDecision;if(!d||d.id!==decisionId||d.generation!==(ctx.live?.generation??"fixture"))throw Error("Stale warning");if(d.state==="awaiting")return s;const ready=decisionWindow(Date.now(),d,observation);if(!ready)throw Error("Decision window unavailable");return event(tx,s,key,"pitch_extension_decision_ready",{stageDeadlineAt:new Date(ready.decisionDeadline),contextState:{...s.contextState as object,extensionDecision:ready}},{decisionId,observation});}));return replay?result:protectStage(result,owner);
}
export async function extendPitch(owner:string,id:string,version:number,key:string,decisionId?:string){
 let replay=false;const result=await withDatabase(db=>db.transaction(async tx=>{if(decisionId){const prior=await decisionReplay(tx,owner,id,decisionId,"accept");if(prior){replay=true;return prior;}}const s=await locked(tx,owner,id,decisionId?undefined:version,key);idle(s,"pitch");withinStage(s);const p=snapshot(s);
 if(!stageOptionalActionAllowed(s.configSnapshot,s.currentStage,s.processingState,"request_stage_extension")||s.pitchExtensions>=p.meetingPolicy.pitchMaxExtensions||!s.stageDeadlineAt)throw Error("Extension limit");
 const ctx=s.contextState as {extensionDecision?:ExtensionDecision;live?:{generation?:string}};const decision=ctx.extensionDecision;if((p.providerMode==="napster"||p.meetingPolicy.optionalTimeStrategy)&&(!decision||decision.id!==decisionId||decision.generation!==(ctx.live?.generation??"fixture")||decision.state!=="awaiting"||Date.parse(decision.decisionDeadline)<=Date.now()))throw Error("Explicit current extension decision required");
 const grace=pinnedSpeechGrace(s.configSnapshot),tail=p.reservationPolicy.finalizationReserveSeconds+((p.providerMode==="napster"||p.meetingPolicy.optionalTimeStrategy)?pitchTailSeconds(p.meetingPolicy,0,grace,pinnedChallengeReserve(s.configSnapshot)):0);
 const boundary=decision?extendedPitchBoundary({now:Date.now(),decisionCap:Date.parse(decision.nextDeadline),seconds:decision.extensionSeconds,grace,activeDeadline:activeLimit(s).getTime(),tailSeconds:tail}):{target:s.stageDeadlineAt.getTime()+p.meetingPolicy.pitchExtensionSeconds*1000,hard:s.stageDeadlineAt.getTime()+p.meetingPolicy.pitchExtensionSeconds*1000};if(!boundary||boundary.hard+tail*1000>activeLimit(s).getTime())throw Error("Insufficient finalization reserve");const next=new Date(boundary.hard),target=new Date(boundary.target);
 // Extend the stage within the already reserved provider lifetime; never extend the provider lease.
 if(isSmoke(s.configSnapshot))throw Error("Smoke test cannot extend");
 if(p.providerMode!=="isolated-test"){const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global"));const [u]=await tx.select().from(users).where(eq(users.id,owner));if(!u||(s.budgetPool==="public"?!publicReleaseReady(g):!supervisedAccess(g?.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)||!supervisedSnapshotAllowed(s.configSnapshot,g?.usagePolicy,u.clerkUserId,s.bossId,process.env.BALDBOSS_TEST_CLERK_IDS)))throw Error("Provider deadline extension not authorized");}
 return event(tx,s,key,"pitch_extended",{stageDeadlineAt:next,pitchExtensions:s.pitchExtensions+1,contextState:{...s.contextState as object,extensionDecision:null,pitchBoundaryChecked:null,pitchBoundaryReason:null,pitchBoundaryPendingAt:null,stageTargetAt:target.toISOString(),lastPitchExtension:decision?{id:decision.id,seconds:decision.extensionSeconds,targetAt:target.toISOString()}:null}},{decisionId:decision?.id??null,extensionSeconds:decision?.extensionSeconds??p.meetingPolicy.pitchExtensionSeconds,targetAt:target.toISOString(),hardDeadlineAt:next.toISOString()});
 }));
 return replay?result:protectStage(result,owner);
}

 // A provider-generated proposal draft is a candidate, not an official snapshot or user confirmation.
 export async function storePitchCandidate(owner:string,id:string,version:number,key:string,input:unknown){
  const candidate=proposalSchema.parse(input);
  return withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"pitch");withinStage(s);if(isLiveNapster(s)&&!hasProposalContent(candidate))throw Error("Substantive proposal unavailable");if(snapshot(s).providerMode==="napster"&&!runtimeStageActions(s.configSnapshot,s.currentStage,s.processingState,s.contextState).includes("request_stage_transition"))throw Error("Time decision pending");
   const p=checkpointPolicy(s.configSnapshot,"pitch"),target=Date.parse((s.contextState as {stageTargetAt?:string}).stageTargetAt??"");const existing=(s.contextState as {researchAttempts?:Record<string,CheckpointAttempt>}).researchAttempts?.pitch;const gate=p?.requirement==="required"&&!existing&&(p.timing==="when_identified"||Date.now()>=target-p.maxSeconds*1000)?await gateResearch(tx,s,key,{request:true,candidate}):null;
   return event(tx,s,key,"proposal_candidate_received",{contextState:{...s.contextState as object,pitchCandidate:candidate,researchCheckpoint:researchCheckpoint((s.contextState as {researchCheckpoint?:unknown}).researchCheckpoint,!!(s.configSnapshot as {boss?:{research?:{enabled?:boolean}}}).boss?.research?.enabled),...gate?.context}},{candidateSource:"provider_summary"});
  }));
 }

// Capture and assessment have separate bounded allowances on new pinned policies.
export async function beginPitchCapture(owner:string,id:string,version:number,key:string,source:PitchCaptureSource="manual_done_pitching",decisionId?:string){
 await requireLiveStage(owner,id);
 let replay=false;const result=await withDatabase(db=>db.transaction(async tx=>{if(decisionId&&source==="extension_declined"){const prior=await decisionReplay(tx,owner,id,decisionId,"decline");if(prior){replay=true;return prior;}}const s=await locked(tx,owner,id,decisionId&&source==="extension_declined"?undefined:version,key);idle(s,"pitch");if(isSmoke(s.configSnapshot))throw Error("Smoke test does not start evaluation");
 const now=Date.now(),p=snapshot(s),ctx=s.contextState as {stageTargetAt?:string;extensionDecision?:ExtensionDecision;pitchBoundaryChecked?:string};const hard=s.stageDeadlineAt?.getTime()??NaN,target=Date.parse(ctx.stageTargetAt??"");
 if((isLiveNapster(s)||p.meetingPolicy.optionalTimeStrategy)&&!pitchCaptureAuthorized({source,now,target,hard,decision:ctx.extensionDecision,decisionId,hasFacts:pitchFacts(s),boundaryChecked:!!ctx.stageTargetAt&&ctx.pitchBoundaryChecked===ctx.stageTargetAt}))throw Error("Pitch completion is unavailable at this boundary");
 const gate=await gateResearch(tx,s,key,{request:true,forceBoundary:now>=hard||!!ctx.extensionDecision});if(gate&&gate.action!=="allow")return event(tx,s,key,"research_checkpoint_pending",{contextState:gate.context});
 const extra=pitchCaptureAllowance(p.meetingPolicy),until=deadline(s,p.meetingPolicy.assessmentHardTimeoutSeconds+extra,true);
 const captureAt=extra?Math.min(now+extra*1000,until.getTime()-p.meetingPolicy.assessmentHardTimeoutSeconds*1000):Math.max(now+1000,until.getTime()-Math.min(10000,Math.floor((until.getTime()-now)/2)));
 if(captureAt-now<1000||until.getTime()-now<3000)throw Error("No safe assessment reserve");
 return event(tx,s,key,"processing_started",{processingState:"initial_assessment",processingDeadlineAt:until,contextState:{...s.contextState as object,...gate?.context,pitchCapturePending:true,extensionDecision:null,pitchCaptureDeadlineAt:new Date(captureAt).toISOString(),pitchCaptureBoundaryAt:new Date(Math.min(now,hard||now)).toISOString(),...(isLiveNapster(s)&&continuationMs((s.configSnapshot as {boss?:{research?:{providerTurnDetection?:unknown}}}).boss?.research?.providerTurnDetection)>1000?{pitchCaptureNotBeforeAt:new Date(captureNotBefore(now,until.getTime())).toISOString()}: {})}},{source,decisionId:decisionId??null,targetAt:ctx.stageTargetAt??null,hardDeadlineAt:s.stageDeadlineAt?.toISOString()??null});
 }));if(replay)return result;if(await stopForResearch(result,owner))return result;if(result.processingState==="idle")return result;console.info("BALDBOSS_PITCH_CAPTURE_STARTED",JSON.stringify({sessionId:id,source,decisionId:decisionId??null}));return protectStage(result,owner);
}

function endingCap(s:Session){return activeLimit(s).getTime()-snapshot(s).reservationPolicy.finalizationReserveSeconds*1000;}
function endingContext(s:Session){const p=endingPolicy(s.configSnapshot),e=readEndingState(s.contextState);if(!p||!e||s.currentStage!=="verdict")throw Error("Ending flow unavailable");return {p,e};}
export async function openVerdictDecision(owner:string,id:string,version:number,key:string,endingId:string,observation:"adjacent_speech"|"bounded_fallback"){
 await requireLiveStage(owner,id);
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"verdict");const {p,e}=endingContext(s);
 if(e.id!==endingId||e.phase!=="conclusion"||observation==="bounded_fallback"&&Date.now()<Date.parse(e.deadline))throw Error("Conclusion not ready");
 const next=nextDecision(e,key,Date.now(),endingCap(s),p,observation);if(!next)throw Error("No protected decision window");
 return event(tx,s,key,"verdict_decision_opened",{stageDeadlineAt:new Date(next.deadline),contextState:{...s.contextState as object,ending:next}},{observation});
 }));return protectStage(result,owner);
}
export async function acceptVerdictChallenge(owner:string,id:string,version:number,key:string,endingId:string,input:unknown){
 await requireLiveStage(owner,id);
 const v=challengeRequestSchema.parse(input);
 let replay=false;const result=await withDatabase(db=>db.transaction(async tx=>{const prior=await decisionReplay(tx,owner,id,endingId,"challenge");if(prior){replay=true;return prior;}const s=await locked(tx,owner,id,undefined,key);idle(s,"verdict");const {p,e}=endingContext(s);
 if(e.id!==endingId||!challengeAvailable(p,e,Date.now(),activeLimit(s).getTime(),snapshot(s).reservationPolicy.finalizationReserveSeconds,snapshot(s).meetingPolicy.verdictSeconds,snapshot(s).meetingPolicy.assessmentHardTimeoutSeconds))throw Error("Challenge unavailable within reserved time");
 if(v.source!=="owner"&&!p.allowVoiceDecision)throw Error("Voice decision disabled");
 if(snapshot(s).providerMode==="napster"){const [g]=await tx.select({usage:appConfig.usagePolicy}).from(appConfig).where(eq(appConfig.id,"global"));const a=schedulerLedger(g?.usage).allocations[s.id];if(!a||a.closed||a.unused<24)throw Error("Insufficient protected scheduler allowance");}
 if(v.rubricItemIds.some(i=>!snapshot(s).rubric.items.some(r=>r.id===i)))throw Error("Foreign criterion");
 const [published]=await tx.select({id:evaluationReports.id}).from(evaluationReports).where(eq(evaluationReports.sessionId,id));if(published)throw Error("Report already published");
 const [final]=await tx.select().from(assessments).where(and(eq(assessments.sessionId,id),eq(assessments.phase,"final"))).orderBy(desc(assessments.revisionNo)).limit(1);if(!final?.finalizedAt)throw Error("Final assessment unavailable");
 const now=Date.now(),until=now+p.challengeSeconds*1000;
 const next:EndingState={...e,id:key,phase:"challenge",count:e.count+1,openedAt:new Date(now).toISOString(),deadline:new Date(until).toISOString(),challenge:{...v,id:key,startedAt:new Date(now).toISOString(),baseRevision:final.revisionNo}};
 return event(tx,s,key,"verdict_challenge_accepted",{stageDeadlineAt:new Date(until),contextState:{...s.contextState as object,ending:next}},{decisionId:endingId,challengeId:key,count:next.count,source:v.source,criterionIds:v.rubricItemIds});
 }));return replay?result:protectStage(result,owner);
}
export async function startChallengeReassessment(owner:string,id:string,version:number,key:string,reason:string,affected?:string[]){
 await requireLiveStage(owner,id);
 const why=z.string().trim().min(3).max(1000).parse(reason);
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"verdict");withinStage(s);const {p,e}=endingContext(s);if(e.phase!=="challenge"||!e.challenge)throw Error("No accepted challenge");
 const affectedIds=affected===undefined?e.challenge.rubricItemIds:z.array(z.uuid()).min(1).max(100).parse(affected);if(new Set(affectedIds).size!==affectedIds.length||affectedIds.some(i=>!e.challenge!.rubricItemIds.includes(i))||affected===undefined&&e.challenge.rubricItemIds.length>1)throw Error("Specify the affected criteria for reassessment");
 const now=Date.now(),until=Math.min(now+snapshot(s).meetingPolicy.assessmentHardTimeoutSeconds*1000,Date.parse(e.challenge.startedAt)+p.maxAdditionalSeconds*1000-e.usedMs,endingCap(s)-(p.decisionSeconds+snapshot(s).meetingPolicy.verdictSeconds)*1000);
 if(until-now<snapshot(s).meetingPolicy.assessmentHardTimeoutSeconds*1000)throw Error("Insufficient protected reassessment time");
 const evidence=await tx.select({id:researchFindings.id}).from(researchFindings).where(eq(researchFindings.sessionId,id));
 const next:EndingState={...e,phase:"reassessment",deadline:new Date(until).toISOString(),challenge:{...e.challenge,rubricItemIds:affectedIds}};
 return event(tx,s,key,"challenge_reassessment_started",{processingState:"final_assessment",processingDeadlineAt:new Date(until),contextState:{...s.contextState as object,ending:next,assessmentEvidenceIds:evidence.map(f=>f.id),challengeReassessmentReason:why}},{challengeId:e.challenge.id});
 }));return protectStage(result,owner);
}
export async function finishChallengeRound(owner:string,id:string,version:number,key:string,revised:boolean){
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);const {p,e}=endingContext(s);if(!e.challenge||!(e.phase==="challenge"||e.phase==="reassessment"))throw Error("No current challenge");
 const [latest]=await tx.select().from(assessments).where(and(eq(assessments.sessionId,id),eq(assessments.phase,"final"))).orderBy(desc(assessments.revisionNo)).limit(1);
 const persisted=!!latest?.finalizedAt&&latest.revisionNo===e.challenge.baseRevision+1&&(latest.challenge as {id?:string})?.id===e.challenge.id;
 if(revised!==persisted)throw Error("Challenge assessment state changed");
 const now=Date.now(),base={...e,usedMs:spentChallenge(e,now),challenge:undefined};
 const until=conclusionDeadline(now,activeLimit(s).getTime(),snapshot(s).reservationPolicy.finalizationReserveSeconds,p.decisionSeconds);
 const next=persisted&&until>now?conclusionState(key,now,until,base):nextDecision(base,key,now,endingCap(s),p);
 if(!next)throw Error("Ending reserve elapsed");
 return event(tx,s,key,persisted?"challenge_reassessment_completed":"challenge_resolved_without_revision",{processingState:"idle",processingDeadlineAt:null,stageDeadlineAt:new Date(next.deadline),contextState:{...s.contextState as object,ending:next,challengeReassessmentReason:null}},{challengeId:e.challenge.id,revisionNo:latest?.revisionNo??0});
 }));return protectStage(result,owner);
}

export async function markVerdictFinish(owner:string,id:string,version:number,key:string,endingId:string,voice:{source:"provider_observed"|"agent_interpreted";utterance:string}){
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,version,key);idle(s,"verdict");withinStage(s);const {p,e}=endingContext(s);if(!p.allowVoiceDecision||e.phase!=="decision"||e.id!==endingId)throw Error("No current voice decision");
 if((s.configSnapshot as {timingTrial?:string}).timingTrial==="bounded-turn-v2"){const now=Date.now(),until=Math.min(endingCap(s),now+15000);if(until<=now)throw Error("No protected farewell window");return event(tx,s,key,"verdict_voice_finish_pending",{stageDeadlineAt:new Date(until),contextState:{...s.contextState as object,verdictFinishPendingAt:new Date(now).toISOString(),ending:{...e,deadline:new Date(until).toISOString()}}},{source:voice.source,utterance:voice.utterance.slice(0,500)});}
 return event(tx,s,key,"verdict_voice_finished",{status:"ending",processingState:"finalizing",terminationReason:"verdict_voice_finished"},{source:voice.source,utterance:voice.utterance.slice(0,500)});
 }));return result.status==="active"?protectStage(result,owner):result;
}

// Preview-only pinned experiment. Browser observations can borrow bounded time, never increase the active or outer reservation.
export async function holdTrialTurn(owner:string,id:string,connection:string,stage:"pitch"|"improvement"|"verdict",expected:string,reason:"user_speech"|"boss_speech"|"pending_audio"){
 const result=await withDatabase(db=>db.transaction(async tx=>{const s=await locked(tx,owner,id,undefined,"turn-hold:"+stage+":"+expected);const c=s.configSnapshot as {timingTrial?:string};const v2=c.timingTrial==="bounded-turn-v2";if((v2?stage!=="verdict":c.timingTrial!=="bounded-turn-v1"||stage==="verdict")||!isLiveNapster(s)||s.providerConnectionId!==connection||s.currentStage!==stage||s.processingState!=="idle"||s.stageDeadlineAt?.toISOString()!==expected)return null;
 const ctx=s.contextState as {extensionDecision?:unknown;trialHolds?:Partial<Record<"pitch"|"improvement"|"verdict",number>>;verdictFinishPendingAt?:string};const ending=readEndingState(s.contextState);if(stage!=="verdict"&&ctx.extensionDecision||stage==="verdict"&&(ending?.phase!=="decision"||ctx.verdictFinishPendingAt))return null;const p=snapshot(s),count=ctx.trialHolds?.[stage]??0,grace=pinnedSpeechGrace(s.configSnapshot),tail=stage==="verdict"?p.reservationPolicy.finalizationReserveSeconds:stage==="pitch"?pitchTailSeconds(p.meetingPolicy,p.reservationPolicy.finalizationReserveSeconds,grace,pinnedChallengeReserve(s.configSnapshot)):p.reservationPolicy.finalizationReserveSeconds+p.meetingPolicy.verdictSeconds+p.meetingPolicy.assessmentHardTimeoutSeconds+(endingPolicy(s.configSnapshot)?.decisionSeconds??0)+grace;
 const next=trialHoldDeadline({now:Date.now(),deadline:Date.parse(expected),activeEnd:activeLimit(s).getTime(),tailSeconds:tail,count});if(next===null)return null;
 const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global"));const allocation=schedulerLedger(g?.usagePolicy).allocations[s.id];if(!allocation||allocation.closed||allocation.unused<20)return null;
 const target=new Date(next-Math.min(6000,grace*1000)).toISOString();return event(tx,s,"turn-hold:"+stage+":"+expected,"conversational_deadline_extended",{stageDeadlineAt:new Date(next),contextState:{...s.contextState as object,...(stage==="verdict"&&ending?{ending:{...ending,deadline:new Date(next).toISOString()}}:{stageTargetAt:target,...(stage==="pitch"?{pitchBoundaryPendingAt:target}:{})}),trialHolds:{...ctx.trialHolds,[stage]:count+1}}},{reason,previousDeadline:expected,deadline:new Date(next).toISOString(),count:count+1});}));
 if(!result)return {extended:false};await protectStage(result,owner);return {extended:true,deadline:result.stageDeadlineAt!.toISOString()};
}
