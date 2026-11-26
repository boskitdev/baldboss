import {requireUser} from "@/common/server/auth";
import {getDatabase} from "@/integrations/database/client.server";
import {bosses} from "@/integrations/database/schema";
import {and,eq} from "drizzle-orm";
import {notFound} from "next/navigation";
import {z} from "zod";
import {PreparationForm} from "@/modules/sessions/components/preparation-form";
export default async function Prepare({params}:{params:Promise<{bossId:string}>}){const user=await requireUser();const {bossId}=await params;if(!z.uuid().safeParse(bossId).success)notFound();const [boss]=await getDatabase().select().from(bosses).where(and(eq(bosses.id,bossId),eq(bosses.status,"published")));if(!boss)notFound();
 return <main className="mx-auto max-w-2xl space-y-6 p-6"><h1 className="text-3xl font-bold">Prepare to meet {boss.displayName}</h1><p>{boss.description}</p><p>Available allowance: {Math.max(0,user.grantedSeconds-user.chargedSeconds-user.reservedSeconds)}s</p><p className="rounded border border-yellow-600 p-3">Live connection safety has not been verified. You may test your microphone without starting a paid session.</p><PreparationForm/></main>
}
