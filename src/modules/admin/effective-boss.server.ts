import "server-only";
import {effectiveDuration} from "@/modules/sessions/duration-policy";
import {activeReservation} from "@/modules/sessions/controlled-policy";
import {eq} from "drizzle-orm";
import {withDatabase} from "@/integrations/database/transaction.server";
import {bosses,appConfig} from "@/integrations/database/schema";
import {loadAssignedRubric} from "@/modules/bosses/assigned-rubric.server";
import {buildBossSnapshot} from "@/modules/bosses/configuration";
import {resolveStagePlan} from "@/config/stage-plan";
import {meetingPolicySchema} from "@/config/policies";
import {composeMeetingProfile} from "@/modules/sessions/meeting-instructions";
export async function effectiveBossPreview(id:string){
 return withDatabase(db=>db.transaction(async tx=>{
 const [b]=await tx.select().from(bosses).where(eq(bosses.id,id));const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!b||!g||!b.rubricVersionId)throw Error("Missing assigned configuration");
 const assigned=await loadAssignedRubric(tx,b.rubricVersionId),snapshot=buildBossSnapshot(b,assigned.rubric,g.meetingPolicy);
 const inheritedPolicy=meetingPolicySchema.parse(g.meetingPolicy);const inheritedPlan=resolveStagePlan(inheritedPolicy.stagePlan,snapshot.rubric.items,true);
 return {duration:effectiveDuration(snapshot.meetingPolicy,activeReservation("evaluation",process.env.BALDBOSS_TEST_RESERVATION_POLICY,snapshot.meetingPolicy)),snapshot,inheritedPolicy,inheritedPlan,version:assigned.version,rootId:assigned.rootId,description:assigned.description,detailItems:assigned.detailItems,profile:composeMeetingProfile(snapshot.rubric,snapshot.meetingPolicy,"",{integration:false,research:snapshot.boss.research.enabled,language:typeof snapshot.boss.research.providerLanguage==="string"?snapshot.boss.research.providerLanguage:undefined,persona:snapshot.boss.persona,stagePlan:snapshot.stagePlan})};
 }));
}
