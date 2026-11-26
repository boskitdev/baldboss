import "server-only";
import { and,eq,ne } from "drizzle-orm";
import { getDatabase } from "@/integrations/database/client.server";
import { bosses,criteria,rubrics } from "@/integrations/database/schema";
import type { SlugNamespace } from "@/common/validation/slug.schema";
export async function isSlugAvailable(namespace:SlugNamespace,slug:string,excludeId?:string){
 const table={bosses,criteria,rubrics}[namespace];
 const existing=await getDatabase().select({id:table.id}).from(table).where(and(eq(table.slug,slug),excludeId?ne(table.id,excludeId):undefined)).limit(1);
 return existing.length===0;
}
