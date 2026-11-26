import "server-only";
import { eq } from "drizzle-orm";
import { withDatabase } from "@/integrations/database/transaction.server";
import { usageDefaults } from "@/config/policies";
import { users, usageLedger } from "@/integrations/database/schema";
export class AccountUnavailableError extends Error { constructor(){super("Account unavailable");this.name="AccountUnavailableError";} }
export async function provisionUser(clerkUserId:string,email:string|null,displayName:string|null){
 const admin=(process.env.ADMIN_USER_IDS??"").split(",").map(x=>x.trim()).includes(clerkUserId);
 return withDatabase(db=>db.transaction(async tx=>{
  const [inserted]=await tx.insert(users).values({clerkUserId,email,displayName,role:admin?"admin":"user",grantedSeconds:usageDefaults.freeLifetimeSeconds}).onConflictDoNothing({target:users.clerkUserId}).returning();
  if(inserted){
   await tx.insert(usageLedger).values({userId:inserted.id,entryType:"grant",grantedDeltaSeconds:usageDefaults.freeLifetimeSeconds,idempotencyKey:"initial-grant:"+inserted.id,reasonCode:"initial-lifetime-allowance",reason:"Initial lifetime allowance"});
   return inserted;
  }
  const [existing]=await tx.select().from(users).where(eq(users.clerkUserId,clerkUserId)).for("update");
  if(!existing)throw new Error("User provisioning conflict");
  if(existing.status!=="active")throw new AccountUnavailableError();
  const [updated]=await tx.update(users).set({email,displayName,role:admin?"admin":"user",updatedAt:new Date()}).where(eq(users.id,existing.id)).returning();
  return updated;
 }));
}
