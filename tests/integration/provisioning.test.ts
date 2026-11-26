import { describe,expect,it,vi } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
vi.mock("server-only",()=>({}));
import { provisionUser,AccountUnavailableError } from "../../src/modules/users/provision.server";
import { withDatabase } from "../../src/integrations/database/transaction.server";
import { users,usageLedger } from "../../src/integrations/database/schema";
const isolated=process.env.BALDBOSS_RUN_DB_TESTS==="1"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.VERCEL_ENV==="preview"&&!!process.env.DATABASE_URL;
describe.skipIf(!isolated)("isolated real provisioning",()=>{
 it("concurrent first login, repeat login, allowlist, blocked/deleted and ledger consistency",async()=>{
  const subject="p1-isolated-"+randomUUID(), original=process.env.ADMIN_USER_IDS;
  try{
   process.env.ADMIN_USER_IDS="";
   const all=await Promise.all(Array.from({length:5},()=>provisionUser(subject,null,"Isolated fixture")));
   const id=all[0].id;
   expect(new Set(all.map(u=>u.id)).size).toBe(1);
   expect(all.every(u=>u.grantedSeconds===600&&u.role==="user")).toBe(true);
   expect((await provisionUser(subject,null,"Updated fixture")).grantedSeconds).toBe(600);
   process.env.ADMIN_USER_IDS=subject;
   expect((await provisionUser(subject,null,null)).role).toBe("admin");
   process.env.ADMIN_USER_IDS="";
   expect((await provisionUser(subject,null,null)).role).toBe("user");
   await withDatabase(async db=>{
    const entries=await db.select().from(usageLedger).where(eq(usageLedger.userId,id));
    expect(entries).toHaveLength(1);expect(entries[0].grantedDeltaSeconds).toBe(600);
    const [user]=await db.select().from(users).where(eq(users.id,id));
    expect(user.grantedSeconds).toBe(entries.reduce((a,b)=>a+b.grantedDeltaSeconds,0));
    expect(user.reservedSeconds).toBe(entries.reduce((a,b)=>a+b.reservedDeltaSeconds,0));
    expect(user.chargedSeconds).toBe(entries.reduce((a,b)=>a+b.chargedDeltaSeconds,0));
    await db.update(users).set({status:"blocked"}).where(eq(users.id,id));
   });
   await expect(provisionUser(subject,null,null)).rejects.toBeInstanceOf(AccountUnavailableError);
   await withDatabase(db=>db.update(users).set({status:"deleted",deletedAt:new Date()}).where(eq(users.id,id)));
   await expect(provisionUser(subject,null,null)).rejects.toBeInstanceOf(AccountUnavailableError);
  }finally{if(original===undefined)delete process.env.ADMIN_USER_IDS;else process.env.ADMIN_USER_IDS=original;}
 },60000);
});
