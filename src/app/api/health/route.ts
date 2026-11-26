import { sql } from "drizzle-orm";
import { getDatabase } from "@/integrations/database/client.server";
export const dynamic = "force-dynamic";
export async function GET(){
 const headers={"Cache-Control":"no-store"};
 try { await getDatabase().execute(sql`select 1`); return Response.json({status:"ok",database:"reachable",liveEnabled:false},{headers}); }
 catch { return Response.json({status:"unavailable",database:"unreachable",liveEnabled:false},{status:503,headers}); }
}
