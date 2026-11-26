import { AdminHeader } from "./admin-header";
import Link from "next/link";
export function AdminShell({children}:{children:React.ReactNode}){return <div className="min-h-dvh"><AdminHeader/><div className="mx-auto grid max-w-7xl gap-6 px-6 py-6 md:grid-cols-[200px_minmax(0,1fr)]"><aside><nav aria-label="Admin navigation" className="flex flex-col gap-2"><Link href="/admin" className="rounded-md bg-zinc-800 px-3 py-2 text-sm font-medium">Overview</Link></nav></aside><main className="min-w-0">{children}</main></div></div>;}
