import { requireAuth } from "@/common/server/auth";
export default async function Dashboard(){await requireAuth();return <main className="mx-auto max-w-5xl p-6"><h1 className="mt-12 text-3xl font-bold">My Office</h1><p className="mt-3 text-zinc-400">Meeting history and quota will be available after persistence is enabled.</p></main>;}
