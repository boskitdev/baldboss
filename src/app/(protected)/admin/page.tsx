import {publicReleaseReady} from "@/modules/sessions/public-execution";
import { requireAdmin } from "@/common/server/auth";
import { sql } from "drizzle-orm";
import { getDatabase } from "@/integrations/database/client.server";
import { appConfig } from "@/integrations/database/schema";
import { eq } from "drizzle-orm";
function dollars(value:bigint){return "$"+(value/1000000n).toString()+"."+(value%1000000n).toString().padStart(6,"0");}
export default async function AdminPage(){
 await requireAdmin();
 const db=getDatabase();
 const result=await db.execute(sql`select (select count(*)::int from users where status <> 'deleted' and clerk_user_id ~ '^user_[A-Za-z0-9]+,(select count(*)::int from sessions) as sessions,(select count(*)::int from sessions where status in ('pending','active','disconnected','ending')) as unfinished,(select count(*)::int from assessments where status='complete') as evaluations,(select count(*)::int from evaluation_reports where status='complete') as reports`);
 const counts=result.rows[0];
 const [config]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 return <><h1 className="text-3xl font-bold">BaldBoss HQ</h1><p className="mt-3 text-zinc-400">{publicReleaseReady(config)?"Published Bosses are live for signed-in users, subject to allowance and capacity.":"Public live admission is paused."}</p>
 <dl className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">{[["Registered users",counts.users],["Sessions",counts.sessions],["Unfinished sessions",counts.unfinished],["Completed assessments",counts.evaluations],["Completed evaluations",counts.reports]].map(([label,value])=><div key={String(label)} className="rounded-lg border border-zinc-700 p-4"><dt className="text-zinc-400">{String(label)}</dt><dd className="mt-2 text-2xl font-bold">{String(value)}</dd></div>)}</dl>
 <h2 className="mt-8 text-xl font-semibold">Configured budget (USD)</h2>{config?<dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">{[["Public",config.publicBudgetMicrousd,config.publicReservedMicrousd,config.publicChargedMicrousd],["Reserve",config.reserveBudgetMicrousd,config.reserveReservedMicrousd,config.reserveChargedMicrousd]].map(([label,budget,reserved,charged])=><div key={String(label)} className="rounded border border-zinc-700 p-4"><dt>{String(label)}</dt><dd>Budget {dollars(budget as bigint)} · Reserved {dollars(reserved as bigint)} · Charged {dollars(charged as bigint)} · Available {dollars((budget as bigint)-(reserved as bigint)-(charged as bigint))}</dd></div>)}</dl>:<p className="mt-3 text-zinc-400">Global configuration has not been seeded.</p>}<p className="mt-4 text-sm text-zinc-400">Configured limits are not a verified provider balance.</p></>;
}
) as users,(select count(*)::int from sessions) as sessions,(select count(*)::int from sessions where status in ('pending','active','disconnected','ending')) as unfinished,(select count(*)::int from assessments where status='complete') as evaluations,(select count(*)::int from evaluation_reports where status='complete') as reports`);
 const counts=result.rows[0];
 const [config]=await db.select().from(appConfig).where(eq(appConfig.id,"global"));
 return <><h1 className="text-3xl font-bold">BaldBoss HQ</h1><p className="mt-3 text-zinc-400">{publicReleaseReady(config)?"Published Bosses are live for signed-in users, subject to allowance and capacity.":"Public live admission is paused."}</p>
 <dl className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">{[["Registered users",counts.users],["Sessions",counts.sessions],["Unfinished sessions",counts.unfinished],["Completed assessments",counts.evaluations],["Completed evaluations",counts.reports]].map(([label,value])=><div key={String(label)} className="rounded-lg border border-zinc-700 p-4"><dt className="text-zinc-400">{String(label)}</dt><dd className="mt-2 text-2xl font-bold">{String(value)}</dd></div>)}</dl>
 <h2 className="mt-8 text-xl font-semibold">Configured budget (USD)</h2>{config?<dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">{[["Public",config.publicBudgetMicrousd,config.publicReservedMicrousd,config.publicChargedMicrousd],["Reserve",config.reserveBudgetMicrousd,config.reserveReservedMicrousd,config.reserveChargedMicrousd]].map(([label,budget,reserved,charged])=><div key={String(label)} className="rounded border border-zinc-700 p-4"><dt>{String(label)}</dt><dd>Budget {dollars(budget as bigint)} · Reserved {dollars(reserved as bigint)} · Charged {dollars(charged as bigint)} · Available {dollars((budget as bigint)-(reserved as bigint)-(charged as bigint))}</dd></div>)}</dl>:<p className="mt-3 text-zinc-400">Global configuration has not been seeded.</p>}<p className="mt-4 text-sm text-zinc-400">Configured limits are not a verified provider balance.</p></>;
}
