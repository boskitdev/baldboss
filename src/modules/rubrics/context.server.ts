import "server-only";
import { and,asc,eq } from "drizzle-orm";
import { getDatabase } from "@/integrations/database/client.server";
import { criterionVersions,rubricItems,rubrics,rubricVersions } from "@/integrations/database/schema";
import { rubricSchema } from "@/integrations/napster/contracts";
export async function loadPublishedRubricContext(versionId:string){
 const db=getDatabase();
 const [r]=await db.select({id:rubricVersions.id,name:rubricVersions.name,evaluationInstructions:rubricVersions.evaluationInstructions}).from(rubricVersions).innerJoin(rubrics,eq(rubrics.id,rubricVersions.rubricId)).where(and(eq(rubricVersions.id,versionId),eq(rubricVersions.status,"published"),eq(rubrics.status,"published"))).limit(1);
 if(!r)throw Error("Published rubric not found");
 const items=await db.select({id:rubricItems.id,criterionId:rubricItems.criterionId,criterionVersionId:rubricItems.criterionVersionId,weightBps:rubricItems.weightBps,name:criterionVersions.name,evaluationInstructions:criterionVersions.evaluationInstructions,researchInstructions:criterionVersions.researchInstructions,requiredContext:criterionVersions.requiredContext,scoringBands:criterionVersions.scoringBands,evidencePolicy:criterionVersions.evidencePolicy}).from(rubricItems).innerJoin(criterionVersions,and(eq(criterionVersions.id,rubricItems.criterionVersionId),eq(criterionVersions.criterionId,rubricItems.criterionId))).where(and(eq(rubricItems.rubricVersionId,r.id),eq(criterionVersions.status,"published"))).orderBy(asc(rubricItems.sortOrder));
 return rubricSchema.parse({...r,items});
}
