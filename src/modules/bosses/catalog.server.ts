import "server-only";
import {and,asc,desc,eq,inArray,sql} from "drizzle-orm";
import {z} from "zod";
import {getDatabase} from "@/integrations/database/client.server";
import {bosses,rubrics,rubricVersions} from "@/integrations/database/schema";
// Read persisted verified Registry state, not live admission or a provider network request.
const ready=sql`${bosses.avatarRef} is not null and ${bosses.avatarRef} <> '' and ${bosses.napsterAgentId} <> '' and ${bosses.researchConfig}->>'verifiedMapping' = 'true' and ${bosses.researchConfig}->>'syncStatus' = 'matched' and coalesce(${bosses.researchConfig}->>'providerVoiceId','') <> '' and ${bosses.researchConfig}->>'providerMode' = 'conversation'`;
export async function loadPublishedBossCatalog(){
 const list=await getDatabase().select({id:bosses.id,displayName:bosses.displayName,description:bosses.description,specialization:bosses.specialization,isDefault:bosses.isDefault}).from(bosses).innerJoin(rubricVersions,eq(bosses.rubricVersionId,rubricVersions.id)).innerJoin(rubrics,eq(rubricVersions.rubricId,rubrics.id)).where(and(eq(bosses.status,"published"),ready,eq(rubricVersions.status,"published"),eq(rubrics.status,"published"))).orderBy(desc(bosses.isDefault),asc(bosses.displayName),asc(bosses.id));
 const safe=list.map(b=>({...b,portraitUrl:'/portraits/'+b.id+'.webp'}));return {defaultBoss:safe.find(b=>b.isDefault)??null,bosses:safe};
}
export async function loadPublishedBoss(id:string){
 if(!z.uuid().safeParse(id).success)return null;
 const [row]=await getDatabase().select({boss:bosses}).from(bosses).innerJoin(rubricVersions,eq(bosses.rubricVersionId,rubricVersions.id)).innerJoin(rubrics,eq(rubricVersions.rubricId,rubrics.id)).where(and(eq(bosses.id,id),eq(bosses.status,"published"),ready,eq(rubricVersions.status,"published"),eq(rubrics.status,"published"))).limit(1);
 return row?.boss??null;
}

export async function loadSupervisedBoss(id:string){
 if(!z.uuid().safeParse(id).success)return null;
 const [row]=await getDatabase().select({boss:bosses}).from(bosses).innerJoin(rubricVersions,eq(bosses.rubricVersionId,rubricVersions.id)).innerJoin(rubrics,eq(rubricVersions.rubricId,rubrics.id)).where(and(eq(bosses.id,id),inArray(bosses.status,["draft","published"]),eq(rubricVersions.status,"published"),eq(rubrics.status,"published"))).limit(1);
 return row?.boss??null;
}
