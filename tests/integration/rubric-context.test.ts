import {expect,it,vi} from "vitest";
import {eq} from "drizzle-orm";
vi.mock("server-only",()=>({}));
import {getDatabase} from "../../src/integrations/database/client.server";
import {rubrics} from "../../src/integrations/database/schema";
import {loadPublishedRubricContext} from "../../src/modules/rubrics/context.server";
const isolated=process.env.BALDBOSS_RUN_DB_TESTS==="1"&&process.env.BALDBOSS_PREVIEW_ISOLATED==="1"&&process.env.VERCEL_ENV==="preview"&&!!process.env.DATABASE_URL;
it.skipIf(!isolated)("loads actual published rubric and immutable criterion versions",async()=>{
 const [r]=await getDatabase().select().from(rubrics).where(eq(rubrics.slug,"product-idea-evaluation"));
 if(!r?.currentVersionId)throw Error("Seeded rubric missing");
 const value=await loadPublishedRubricContext(r.currentVersionId);
 expect(value.items.length).toBeGreaterThan(0);expect(value.items.reduce((n,i)=>n+i.weightBps,0)).toBe(10000);
 expect(value.items.every(i=>i.evaluationInstructions&&i.researchInstructions)).toBe(true);
},15000);
