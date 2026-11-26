import Link from "next/link";
import {getPinnedBossName} from "@/modules/bosses/configuration";
import { requireUser } from "@/common/server/auth";
import { eq, desc, and, inArray } from "drizzle-orm";
import { getDatabase } from "@/integrations/database/client.server";
import { sessions } from "@/integrations/database/schema";
export default async function Dashboard(){
 const user=await requireUser();
 const available=Math.max(0,user.grantedSeconds-user.reservedSeconds-user.chargedSeconds);
 const [unfinished]=await getDatabase().select({id:sessions.id,status:sessions.status,configSnapshot:sessions.configSnapshot}).from(sessions).where(and(eq(sessions.userId,user.id),inArray(sessions.status,["pending","active","disconnected","ending"]))).limit(1);
 const history=await getDatabase().select({id:sessions.id,title:sessions.title,status:sessions.status,configSnapshot:sessions.configSnapshot}).from(sessions).where(eq(sessions.userId,user.id)).orderBy(desc(sessions.createdAt)).limit(10);
 return <main className="mx-auto max-w-5xl p-6"><h1 className="mt-12 text-3xl font-bold">My Office</h1><p className="mt-3 text-zinc-400">{user.displayName||user.email||"Authenticated account"}</p>
 <dl className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">{[["Granted",user.grantedSeconds],["Reserved",user.reservedSeconds],["Consumed",user.chargedSeconds],["Available",available]].map(([label,value])=><div key={label} className="rounded-lg border border-zinc-700 p-4"><dt className="text-zinc-400">{label}</dt><dd className="mt-2 text-2xl font-bold">{value}s</dd></div>)}</dl>
 <nav className="flex gap-4 mt-6"><Link href="/dashboard/meetings">My Meetings</Link><Link href="/dashboard/account">Account</Link></nav>{unfinished&&<section className="mt-6 rounded border border-yellow-600 p-3"><h2>Unresolved meeting</h2><p>{getPinnedBossName(unfinished.configSnapshot)} · {unfinished.status}</p><Link href={"/meeting/"+unfinished.id}>Open meeting</Link></section>}<h2 className="mt-10 text-xl font-semibold">Recent meetings</h2>{history.length?<ul className="mt-3 space-y-2">{history.map(item=><li key={item.id} className="rounded border border-zinc-700 p-3"><Link href={"/dashboard/meetings/"+item.id}>{item.title||"Untitled meeting"} · {getPinnedBossName(item.configSnapshot)} · {item.status}</Link></li>)}</ul>:<p className="mt-3 text-zinc-400">No meetings yet. Live meetings are not enabled yet.</p>}</main>;
}
