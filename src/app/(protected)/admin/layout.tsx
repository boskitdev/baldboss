import { requireAdmin } from "@/common/server/auth";
export default async function AdminLayout({children}:{children:React.ReactNode}) { await requireAdmin(); return <main className="mx-auto max-w-5xl p-6">{children}</main>; }
