import {publicReleaseReady,publicReservation} from "@/modules/sessions/public-execution";
import {publicRequest} from "@/modules/sessions/execution-request.server";
import {effectiveDuration} from "@/modules/sessions/duration-policy";
import Link from "next/link";
import {BossPortrait} from "@/modules/bosses/components/boss-portrait";
import {effectiveBossPreview} from "@/modules/admin/effective-boss.server";
import {stagingRequest} from "@/modules/sessions/execution-request.server";
import {requireUser} from "@/common/server/auth";
import {loadPublishedBoss,loadSupervisedBoss} from "@/modules/bosses/catalog.server";
import {notFound} from "next/navigation";
import {controlledReady,readSupervised,authorizedTestIdentity} from "@/modules/sessions/controlled-policy";
import {PreparationForm} from "@/modules/sessions/components/preparation-form";
import {getDatabase} from "@/integrations/database/client.server";
import {appConfig} from "@/integrations/database/schema";
import {eq} from "drizzle-orm";
export default async function Prepare({params}:{params:Promise<{bossId:string}>}){const user=await requireUser();const {bossId}=await params;const [g]=await getDatabase().select().from(appConfig).where(eq(appConfig.id,"global"));const controlled=await stagingRequest()&&controlledReady(g?.usagePolicy,user.clerkUserId,bossId);const selected=readSupervised(g?.usagePolicy);const knownTester=await stagingRequest()&&selected?.bossId===bossId&&selected.clerkId===user.clerkUserId&&authorizedTestIdentity(user.clerkUserId,process.env.BALDBOSS_TEST_CLERK_IDS);const boss=controlled||knownTester?await loadSupervisedBoss(bossId):await loadPublishedBoss(bossId);if(!boss)notFound();const preview=await effectiveBossPreview(boss.id).catch(()=>null),duration=preview?.duration;const publicEnabled=await publicRequest()&&publicReleaseReady(g);const publicCompatible=publicEnabled&&preview?(()=>{try{return effectiveDuration(preview.snapshot.meetingPolicy,publicReservation(preview.snapshot.meetingPolicy)).compatible;}catch{return false;}})():false;const compatible=selected?.mode==="smoke"||duration?.compatible===true;const available=controlled&&compatible||publicCompatible;const allowance=Math.max(0,user.grantedSeconds-user.chargedSeconds-user.reservedSeconds);
 return <main className="mx-auto max-w-7xl px-4 sm:px-8 py-6"><Link href="/boardroom" className="inline-block mb-5 text-sm text-yellow-400">← Back to the Boardroom</Link><PreparationForm bossId={boss.id} controlled={available} profile={<section className="space-y-3"><BossPortrait name={boss.displayName} url={"/portraits/"+boss.id+".webp"} className="aspect-[4/3] max-w-sm rounded-2xl border border-zinc-700"/><p className="text-xs uppercase font-bold tracking-widest text-yellow-400">Boss Room · {boss.specialization}</p><h1 className="text-4xl font-black">{boss.displayName}</h1><p className="text-zinc-300">{boss.description}</p><div className="grid grid-cols-2 gap-3"><div className="rounded-xl border border-zinc-700 p-3"><p className="text-xs text-zinc-400">Meeting target</p><p className="font-bold">{duration?Math.round(duration.target/60*10)/10+" min":"Unavailable"}</p></div><div className="rounded-xl border border-zinc-700 p-3"><p className="text-xs text-zinc-400">Your allowance</p><p className="font-bold">{Math.floor(allowance/60)}m {String(allowance%60).padStart(2,"0")}s</p></div></div></section>}/></main>
}
