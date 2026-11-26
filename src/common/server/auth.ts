import "server-only";
import { auth, currentUser } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { provisionUser } from "@/modules/users/provision.server";
import { getDatabase } from "@/integrations/database/client.server";
import { sessions } from "@/integrations/database/schema";

export const requireUser = cache(async () => {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const identity = await currentUser();
  if (!identity || identity.id !== userId) redirect("/sign-in");
  const email = identity.primaryEmailAddress?.verification?.status === "verified" ? identity.primaryEmailAddress.emailAddress : null;
  const displayName = [identity.firstName, identity.lastName].filter(Boolean).join(" ") || null;
  return provisionUser(userId,email,displayName);
});
export async function requireAuth() { return (await requireUser()).clerkUserId; }
export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return user.clerkUserId;
}
export async function requireSessionOwner(sessionId: string) {
  const user = await requireUser();
  if (!z.uuid().safeParse(sessionId).success) notFound();
  const [session] = await getDatabase().select().from(sessions).where(and(eq(sessions.id, sessionId),eq(sessions.userId,user.id))).limit(1);
  if (!session) notFound();
  return session;
}
