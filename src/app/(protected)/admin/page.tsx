import { requireAdmin } from "@/common/server/auth";
export default async function AdminPage(){await requireAdmin();return <><h1 className="text-3xl font-bold">BaldBoss HQ</h1><p className="mt-3 text-zinc-400">Administration foundation. Live meetings are disabled.</p></>;}
