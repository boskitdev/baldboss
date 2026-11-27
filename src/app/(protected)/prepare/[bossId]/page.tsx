import {stagingRequest} from "@/modules/sessions/execution-request.server";
import {requireUser} from "@/common/server/auth";
import {loadPublishedBoss,loadSupervisedBoss} from "@/modules/bosses/catalog.server";
import {notFound} from "next/navigation";
import {controlledReady,readSupervised} from "@/modules/sessions/controlled-policy";
import {PreparationForm} from "@/modules/sessions/components/preparation-form";
import {getDatabase} from "@/integrations/database/client.server";
import {appConfig} from "@/integrations/database/schema";
import {eq} from "drizzle-orm";
export default async function Prepare({params}:{params:Promise<{bossId:string}>}){const user=await requireUser();const {bossId}=await params;const [g]=await getDatabase().select().from(appConfig).where(eq(appConfig.id,"global"));const controlled=await stagingRequest()&&controlledReady(g?.usagePolicy,user.clerkUserId,bossId);const boss=controlled?await loadSupervisedBoss(bossId):await loadPublishedBoss(bossId);if(!boss)notFound();
 return <main className="mx-auto max-w-2xl space-y-6 p-6"><h1 className="text-3xl font-bold">Prepare to meet {boss.displayName}</h1><p>{boss.description}</p><p>Available allowance: {Math.max(0,user.grantedSeconds-user.chargedSeconds-user.reservedSeconds)}s</p><p className="rounded border border-yellow-600 p-3">{controlled?"Restricted supervised "+readSupervised(g?.usagePolicy)?.mode+" test. Provider hard spending boundary is not verified. Public admission remains closed.":"Public live admission is disabled. You may test your microphone without starting a paid session."}</p><PreparationForm bossId={boss.id} controlled={controlled}/></main>
}
