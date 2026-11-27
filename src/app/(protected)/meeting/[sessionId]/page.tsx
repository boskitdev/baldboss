import {stagingRequest} from "@/modules/sessions/execution-request.server";
import {requireSessionOwner,requireUser} from "@/common/server/auth";
import Link from "next/link";
import {getPinnedBossName} from "@/modules/bosses/configuration";
import {meetingPolicySchema} from "@/config/policies";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
import {getDatabase} from "@/integrations/database/client.server";
import {assessments,assessmentItems,contributions,researchFindings,appConfig,auditLogs} from "@/integrations/database/schema";
import {and,eq,inArray} from "drizzle-orm";
import {LiveMeeting} from "@/modules/sessions/components/live-meeting";
import {controlledReady,isSmoke} from "@/modules/sessions/controlled-policy";
export default async function Meeting({params}:{params:Promise<{sessionId:string}>}){const {sessionId}=await params,s=await requireSessionOwner(sessionId),u=await requireUser(),db=getDatabase();
 const [g]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));const rubric=runtimeRubricSchema.parse((s.configSnapshot as {rubric:unknown}).rubric);
 const a=await db.select().from(assessments).where(eq(assessments.sessionId,s.id));const items=a.length?await db.select().from(assessmentItems).where(inArray(assessmentItems.assessmentId,a.map(x=>x.id))):[];
 const c=await db.select().from(contributions).where(eq(contributions.sessionId,s.id));const research=await db.select({id:researchFindings.id}).from(researchFindings).where(eq(researchFindings.sessionId,s.id));
 const tools=isSmoke(s.configSnapshot)?await db.select({id:auditLogs.id,action:auditLogs.action}).from(auditLogs).where(and(eq(auditLogs.resourceId,s.id),inArray(auditLogs.action,["provider-tool-invoked","provider-tool-rejected"]))):[];
 const score=(id:string,phase:"initial"|"final")=>{const item=items.find(x=>x.assessmentId===a.find(y=>y.phase===phase)?.id&&x.rubricItemId===id);return item?(item.score??item.status):null;};
 return <main className="mx-auto max-w-6xl space-y-3 p-2 sm:p-6"><h1 className="text-xl font-bold sm:text-3xl">{getPinnedBossName(s.configSnapshot)}</h1><p>Meeting status: {s.status}</p><LiveMeeting providerClosed={!!s.providerClosedAt} billingSettled={!!s.reconciledAt} toolCount={tools.filter(t=>t.action==="provider-tool-invoked").length} toolRejected={tools.filter(t=>t.action==="provider-tool-rejected").length} smoke={isSmoke(s.configSnapshot)} assessmentTargetSeconds={meetingPolicySchema.parse((s.configSnapshot as {meetingPolicy:unknown}).meetingPolicy).assessmentTargetSeconds} brief={s.initialBrief??""} id={s.id} available={Math.max(0,u.grantedSeconds-u.reservedSeconds-u.chargedSeconds)} status={s.status} stage={s.currentStage} processing={s.processingState} deadline={(s.processingDeadlineAt??s.stageDeadlineAt??s.expiresAt).toISOString()} absoluteDeadline={s.expiresAt.toISOString()} rowVersion={s.rowVersion} canConnect={s.status==="pending"&&!s.providerConnectionId&&s.budgetPool==="reserve"&&(await stagingRequest())&&controlledReady(g?.usagePolicy,u.clerkUserId,s.bossId)} criteria={rubric.items.map(i=>({id:i.id,name:i.name,weightBps:i.weightBps,initial:score(i.id,"initial"),final:score(i.id,"final")}))} contributions={c.map(x=>({id:x.id,field:x.fieldKey,before:x.beforeValue,after:x.afterValue,status:x.status}))} researchCount={research.length}/><Link href={"/dashboard/meetings/"+s.id}>Meeting Detail</Link></main>;
}
