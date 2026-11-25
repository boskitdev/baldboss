import { requireAuth } from "@/common/server/auth";
export default async function ProtectedLayout({children}:{children:React.ReactNode}) { await requireAuth(); return children; }
