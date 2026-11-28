import "server-only";
import {eq} from "drizzle-orm";
import {z} from "zod";
import {getDatabase} from "@/integrations/database/client.server";
import {bosses,users} from "@/integrations/database/schema";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
import {buildToolInspection} from "./boss-tools";
export async function inspectBossTools(actorId:string,bossId:string){
 const db=getDatabase();
 const [actor]=await db.select({role:users.role,status:users.status}).from(users).where(eq(users.id,z.uuid().parse(actorId)));
 if(actor?.role!=="admin"||actor.status!=="active")throw Error("Administrator required");
 const [b]=await db.select({id:bosses.id,agentId:bosses.napsterAgentId,revision:bosses.configRevision,status:bosses.status}).from(bosses).where(eq(bosses.id,z.uuid().parse(bossId)));
 if(!b||b.status==="archived")throw Error("Boss unavailable");
 const api=getNapsterReadClient(),agent=await api.getAgent(b.agentId);
 if(agent.functions===undefined||agent.functions.length>100)throw Error("Provider attachment list unavailable");
 const ids=[...new Set(agent.functions)],readable:{id:string;name:string;flow:string}[]=[];
 // Bounded concurrency; only GETs. Never send function headers, URLs, prompts or raw parameters to the browser.
 for(let i=0;i<ids.length;i+=5){
 const chunk=await Promise.allSettled(ids.slice(i,i+5).map(async id=>{const f=await api.getFunction(id);if(f.id!==id)throw Error("Function mismatch");return {id:f.id,name:f.data.name,flow:f.flow};}));
 for(const r of chunk)if(r.status==="fulfilled")readable.push(r.value);
 }
 const [latest]=await db.select({revision:bosses.configRevision,agentId:bosses.napsterAgentId}).from(bosses).where(eq(bosses.id,b.id));
 if(!latest||latest.revision!==b.revision||latest.agentId!==b.agentId)throw Error("Boss changed during readback");
 return buildToolInspection(b.id,b.revision,readable,ids.length,agent.useWebSearch??null);
}
