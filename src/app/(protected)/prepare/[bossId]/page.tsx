import {publicReleaseReady,publicReservation} from "@/modules/sessions/public-execution";
import {publicRequest} from "@/modules/sessions/execution-request.server";
import {effectiveDuration} from "@/modules/sessions/duration-policy";
import Link from "next/link";
import {RoomProfile} from "@/modules/bosses/components/room-profile";
import {effectiveBossPreview} from "@/modules/admin/effective-boss.server";
import {stagingRequest} from "@/modules/sessions/execution-request.server";
import {requireUser} from "@/common/server/auth";
import {loadPublishedBoss,loadSupervisedBoss} from "@/modules/bosses/catalog.server";
import {notFound} from "next/navigation";
import {controlledReady,readSupervised,authorizedLiveIdentity} from "@/modules/sessions/controlled-policy";
import {PreparationForm} from "@/modules/sessions/components/preparation-form";
import {getDatabase} from "@/integrations/database/client.server";
import {appConfig} from "@/integrations/database/schema";
import {eq} from "drizzle-orm";
export default async function Prepare({params}:{params:Promise<{bossId:string}>}){const user=await requireUser();const {bossId}=await params;const [g]=await getDatabase().select().from(appConfig).where(eq(appConfig.id,"global"));const controlled=await stagingRequest()&&controlledReady(g?.usagePolicy,user.clerkUserId,bossId);const selected=readSupervised(g?.usagePolicy,user.clerkUserId,bossId);const knownTester=await stagingRequest()&&selected?.bossId===bossId&&selected.clerkId===user.clerkUserId&&authorizedLiveIdentity(g?.usagePolicy,user.clerkUserId,process.env.BALDBOSS_TEST_CLERK_IDS);const boss=(controlled||knownTester)&&!(g?.usagePolicy as {supervisedRoster?:unknown})?.supervisedRoster?await loadSupervisedBoss(bossId):await loadPublishedBoss(bossId);if(!boss)notFound();const preview=await effectiveBossPreview(boss.id).catch(()=>null),duration=preview?.duration;const publicEnabled=await publicRequest()&&publicReleaseReady(g);const publicCompatible=publicEnabled&&preview?(()=>{try{return effectiveDuration(preview.snapshot.meetingPolicy,publicReservation(preview.snapshot.meetingPolicy)).compatible;}catch{return false;}})():false;const compatible=selected?.mode==="smoke"||duration?.compatible===true;const available=controlled&&compatible||publicCompatible;const allowance=Math.max(0,user.grantedSeconds-user.chargedSeconds-user.reservedSeconds);
 return <main className="mx-auto max-w-[1024px] px-4 sm:px-6 py-6"><Link href="/boardroom" className="inline-block mb-4 text-sm text-yellow-400">← Back to the Boardroom</Link><PreparationForm bossId={boss.id} controlled={available} unavailableReason={allowance<=0?"Your meeting allowance is exhausted.":undefined} profile={<RoomProfile boss={{...boss,portraitUrl:"/portraits/"+boss.id+".webp"}} targetSeconds={duration?.target??null} allowance={allowance}/>}/></main>
}
