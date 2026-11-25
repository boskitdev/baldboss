import { requireAuth } from "@/common/server/auth";
import { UserButton } from "@clerk/nextjs";
import Link from "next/link";
export default async function Dashboard(){await requireAuth();return <main className="mx-auto max-w-5xl p-6"><header className="flex items-center justify-between"><Link href="/" className="font-bold">BALDBOSS.</Link><UserButton/></header><h1 className="mt-12 text-3xl font-bold">My Office</h1><p className="mt-3 text-zinc-400">Meeting history and quota will be available after persistence is enabled.</p></main>;}
