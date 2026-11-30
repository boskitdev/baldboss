import "server-only";
import {and,eq} from "drizzle-orm";
import {rubrics,rubricVersions,rubricItems,criterionVersions} from "@/integrations/database/schema";
import {runtimeRubricSchema} from "@/modules/evaluation/engine";
import {withDatabase} from "@/integrations/database/transaction.server";
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];
export async function loadAssignedRubric(tx:Tx,rubricVersionId:string){
 const [r]=await tx.select().from(rubricVersions).innerJoin(rubrics,eq(rubrics.id,rubricVersions.rubricId)).where(and(eq(rubricVersions.id,rubricVersionId),eq(rubricVersions.status,"published"),eq(rubrics.status,"published")));
 if(!r)throw Error("Published rubric required");
 const rv=r.rubric_versions;
 const items=await tx.select({id:rubricItems.id,criterionId:rubricItems.criterionId,criterionVersionId:rubricItems.criterionVersionId,weightBps:rubricItems.weightBps,name:criterionVersions.name,version:criterionVersions.version,description:criterionVersions.description,groupName:rubricItems.groupName,evaluationInstructions:criterionVersions.evaluationInstructions,researchInstructions:criterionVersions.researchInstructions,requiredContext:criterionVersions.requiredContext,scoringBands:criterionVersions.scoringBands,evidencePolicy:criterionVersions.evidencePolicy}).from(rubricItems).innerJoin(criterionVersions,and(eq(criterionVersions.id,rubricItems.criterionVersionId),eq(criterionVersions.criterionId,rubricItems.criterionId))).where(and(eq(rubricItems.rubricVersionId,rv.id),eq(criterionVersions.status,"published"))).orderBy(rubricItems.sortOrder);
 const rubric=runtimeRubricSchema.parse({id:rv.id,name:rv.name,evaluationInstructions:rv.evaluationInstructions,items,verdictRules:rv.verdictRules,improvementStrategy:rv.improvementStrategy,reportConfig:rv.reportConfig});

 return {rubric,version:rv.version,description:rv.description,rootId:rv.rubricId,detailItems:items.map(i=>({criterionVersionId:i.criterionVersionId,weightBps:i.weightBps,name:i.name,version:i.version,groupName:i.groupName,criterion:i}))};
}
