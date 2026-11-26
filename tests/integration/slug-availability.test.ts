import { expect,it,vi } from "vitest";
import { eq } from "drizzle-orm";
vi.mock("server-only",()=>({}));
import { getDatabase } from "../../src/integrations/database/client.server";
import { isSlugAvailable } from "../../src/common/server/slug.server";
import { criteria } from "../../src/integrations/database/schema";
const isolated=process.env.BALDBOSS_RUN_DB_TESTS==="1"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.VERCEL_ENV==="preview"&&!!process.env.DATABASE_URL;
it.skipIf(!isolated)("real slug availability respects namespace and edit exclusion",async()=>{
 const [criterion]=await getDatabase().select({id:criteria.id}).from(criteria).where(eq(criteria.slug,"customer-problem"));
 expect(criterion).toBeDefined();
 expect(await isSlugAvailable("criteria","customer-problem")).toBe(false);
 expect(await isSlugAvailable("rubrics","customer-problem")).toBe(true);
 expect(await isSlugAvailable("criteria","customer-problem",criterion.id)).toBe(true);
},15000);
