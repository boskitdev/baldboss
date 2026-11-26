import { requireAdmin } from "@/common/server/auth";
import { AdminShell } from "@/modules/admin/components/layout/admin-shell";
export default async function AdminLayout({children}:{children:React.ReactNode}) { await requireAdmin(); return <AdminShell>{children}</AdminShell>; }
