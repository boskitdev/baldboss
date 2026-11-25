import "server-only";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
export async function requireAuth() {
 const {userId} = await auth();
 if (!userId) redirect("/sign-in");
 return userId;
}
export async function requireAdmin() {
 const userId = await requireAuth();
 const ids = (process.env.ADMIN_USER_IDS ?? "").split(",").map(x=>x.trim()).filter(Boolean);
 if (!ids.includes(userId)) redirect("/dashboard");
 return userId;
}
