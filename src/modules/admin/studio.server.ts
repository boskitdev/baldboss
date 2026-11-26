import "server-only";
import {and,eq,desc,sql,inArray} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {users,criteria,criterionVersions,rubrics,rubricVersions,rubricItems,bosses,appConfig,auditLogs,sessions} from "@/integrations/database/schema";
import {criterionInput,rubricInput,bossInput} from "./studio-schema";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
type Tx=Parameters<Parameters<Parameters<typeof withDatabase>[0]>[0]["transaction"]>[0]>[0];
async function admin(tx:Tx,actorId:string){const [u]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(actorId))).for("update");if(u?.status!=="active"||u.role!=="admin")throw Error("Administrator required");}
async function audit(tx:Tx,actorId:string,action:string,resourceType:string,resourceId:string){await tx.insert(auditLogs).values({actorUserId:actorId,actorType:"admin",action,resourceType,resourceId,outcome:"success"});}
export async function saveCriterion(actor:string,input:unknown,id?:string,draftId?:string){
 const v=criterionInput.parse(input);
 return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);
 const [root]=id?await tx.select().from(criteria).where(eq(criteria.id,z.uuid().parse(id))).for("update"):await tx.insert(criteria).values({slug:v.slug,name:v.name,description:v.description}).returning();
 if(!root||root.status==="archived"||root.slug!==v.slug)throw Error("Criterion unavailable or slug changed");
 const {slug:_,...fields}=v;void _;
 let versionId:string;
 if(draftId){const [d]=await tx.update(criterionVersions).set(fields).where(and(eq(criterionVersions.id,z.uuid().parse(draftId)),eq(criterionVersions.criterionId,root.id),eq(criterionVersions.status,"draft"))).returning();if(!d)throw Error("Draft unavailable");versionId=d.id;}
 else{const [latest]=await tx.select({version:criterionVersions.version}).from(criterionVersions).where(eq(criterionVersions.criterionId,root.id)).orderBy(desc(criterionVersions.version)).limit(1);const [d]=await tx.insert(criterionVersions).values({...fields,criterionId:root.id,version:(latest?.version??0)+1}).returning();versionId=d.id;}
 await tx.update(criteria).set({name:v.name,description:v.description,updatedAt:new Date()}).where(eq(criteria.id,root.id));await audit(tx,actor,"save-draft","criterion",root.id);return {id:root.id,versionId};
 }));
}
export async function publishCriterion(actor:string,id:string,versionId:string){return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);
 const [r]=await tx.select().from(criteria).where(eq(criteria.id,z.uuid().parse(id))).for("update");
 const [v]=await tx.select().from(criterionVersions).where(and(eq(criterionVersions.id,z.uuid().parse(versionId)),eq(criterionVersions.criterionId,id))).for("update");
 if(!r||r.status==="archived"||!v||v.status!=="draft")throw Error("Draft unavailable");
 criterionInput.parse({slug:r.slug,name:v.name,description:v.description,evaluationInstructions:v.evaluationInstructions,researchInstructions:v.researchInstructions,requiredContext:v.requiredContext,scoringBands:v.scoringBands,evidencePolicy:v.evidencePolicy});
 await tx.update(criterionVersions).set({status:"published",publishedAt:new Date()}).where(eq(criterionVersions.id,v.id));await tx.update(criteria).set({status:"published",currentVersionId:v.id,name:v.name,description:v.description,updatedAt:new Date()}).where(eq(criteria.id,id));await audit(tx,actor,"publish","criterion",id);
 }));}
export async function saveRubric(actor:string,input:unknown,id?:string,draftId?:string){
 const v=rubricInput.parse(input);
 return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);
 const [r]=id?await tx.select().from(rubrics).where(eq(rubrics.id,z.uuid().parse(id))).for("update"):await tx.insert(rubrics).values({slug:v.slug,name:v.name,description:v.description}).returning();
 if(!r||r.status==="archived"||r.slug!==v.slug)throw Error("Rubric unavailable or slug changed");
 const chosen=await tx.select({id:criterionVersions.id,criterionId:criterionVersions.criterionId}).from(criterionVersions).innerJoin(criteria,eq(criteria.id,criterionVersions.criterionId)).where(and(inArray(criterionVersions.id,v.items.map(i=>i.criterionVersionId)),eq(criterionVersions.status,"published"),eq(criteria.status,"published")));
 if(chosen.length!==v.items.length||new Set(chosen.map(i=>i.criterionId)).size!==chosen.length)throw Error("Invalid published criterion selection");
 const {slug:_,items,...fields}=v;void _;
 let versionId:string;if(draftId){const [d]=await tx.update(rubricVersions).set(fields).where(and(eq(rubricVersions.id,z.uuid().parse(draftId)),eq(rubricVersions.rubricId,r.id),eq(rubricVersions.status,"draft"))).returning();if(!d)throw Error("Draft unavailable");versionId=d.id;await tx.delete(rubricItems).where(eq(rubricItems.rubricVersionId,d.id));}
 else{const [latest]=await tx.select({version:rubricVersions.version}).from(rubricVersions).where(eq(rubricVersions.rubricId,r.id)).orderBy(desc(rubricVersions.version)).limit(1);const [d]=await tx.insert(rubricVersions).values({...fields,rubricId:r.id,version:(latest?.version??0)+1}).returning();versionId=d.id;}
 await tx.insert(rubricItems).values(items.map((i,sortOrder)=>({...i,rubricVersionId:versionId,criterionId:chosen.find(c=>c.id===i.criterionVersionId)!.criterionId,sortOrder})));
 await tx.update(rubrics).set({name:v.name,description:v.description,updatedAt:new Date()}).where(eq(rubrics.id,r.id));await audit(tx,actor,"save-draft","rubric",r.id);return {id:r.id,versionId};
 }));
}
export async function publishRubric(actor:string,id:string,versionId:string){return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);
 const [r]=await tx.select().from(rubrics).where(eq(rubrics.id,z.uuid().parse(id))).for("update");
 const [v]=await tx.select().from(rubricVersions).where(and(eq(rubricVersions.id,z.uuid().parse(versionId)),eq(rubricVersions.rubricId,id))).for("update");
 if(!r||r.status==="archived"||!v||v.status!=="draft")throw Error("Draft unavailable");
 const items=await tx.select({criterionVersionId:rubricItems.criterionVersionId,weightBps:rubricItems.weightBps,groupName:rubricItems.groupName}).from(rubricItems).innerJoin(criterionVersions,eq(criterionVersions.id,rubricItems.criterionVersionId)).innerJoin(criteria,eq(criteria.id,criterionVersions.criterionId)).where(and(eq(rubricItems.rubricVersionId,v.id),eq(criterionVersions.status,"published"),eq(criteria.status,"published"))).orderBy(rubricItems.sortOrder);
 const all=await tx.select({id:rubricItems.id}).from(rubricItems).where(eq(rubricItems.rubricVersionId,v.id));if(all.length!==items.length)throw Error("Archived or unpublished criterion");
 rubricInput.parse({slug:r.slug,name:v.name,description:v.description,evaluationInstructions:v.evaluationInstructions,improvementStrategy:v.improvementStrategy,verdictRules:v.verdictRules,reportConfig:v.reportConfig,items});
 await tx.update(rubricVersions).set({status:"published",publishedAt:new Date()}).where(eq(rubricVersions.id,v.id));await tx.update(rubrics).set({status:"published",currentVersionId:v.id,name:v.name,description:v.description,updatedAt:new Date()}).where(eq(rubrics.id,id));await audit(tx,actor,"publish","rubric",id);
 }));}
export async function archiveDefinition(actor:string,type:"criteria"|"rubrics",id:string){return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);z.uuid().parse(id);
 if(type==="criteria"){const [r]=await tx.update(criteria).set({status:"archived",archivedAt:new Date()}).where(eq(criteria.id,id)).returning();if(!r)throw Error("Missing criterion");}
 else{const [r]=await tx.select().from(rubrics).where(eq(rubrics.id,id)).for("update");if(!r)throw Error("Missing rubric");const [used]=await tx.select({id:bosses.id}).from(bosses).innerJoin(rubricVersions,eq(bosses.rubricVersionId,rubricVersions.id)).where(and(eq(rubricVersions.rubricId,id),eq(bosses.status,"published"))).limit(1);if(used)throw Error("Rubric assigned to published Boss");await tx.update(rubrics).set({status:"archived",archivedAt:new Date()}).where(eq(rubrics.id,id));}
 await audit(tx,actor,"archive",type,id);
 }));}
export async function saveBoss(actor:string,input:unknown,id?:string){
 const v=bossInput.parse(input);
 // Check administrator before any provider request; GET only, no provider configuration changes.
 await withDatabase(db=>db.transaction(tx=>admin(tx,actor)));
 const agent=await getNapsterReadClient().getAgent(v.napsterAgentId);
 if(v.avatarRef&&v.avatarRef!==agent.companionId)throw Error("Companion mapping mismatch");
 return withDatabase(db=>db.transaction(async tx=>{await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");await admin(tx,actor);
 const [rubric]=await tx.select({id:rubricVersions.id}).from(rubricVersions).innerJoin(rubrics,eq(rubrics.id,rubricVersions.rubricId)).where(and(eq(rubricVersions.id,v.rubricVersionId),eq(rubricVersions.status,"published"),eq(rubrics.status,"published")));if(!rubric)throw Error("Published rubric required");
 const fields={...v,avatarRef:agent.companionId,researchConfig:{...v.researchConfig,providerSearchEnabled:agent.useWebSearch??null,verifiedMapping:true,syncStatus:"not-synchronized"}};
 const [b]=id?await tx.update(bosses).set({...fields,configRevision:sql`${bosses.configRevision}+1`,updatedAt:new Date()}).where(and(eq(bosses.id,z.uuid().parse(id)),eq(bosses.slug,v.slug),eq(bosses.status,"draft"))).returning():await tx.insert(bosses).values(fields).returning();
 if(!b)throw Error("Only drafts can be edited");await audit(tx,actor,"save-draft","boss",b.id);return b;
 }));
}
export async function changeBossStatus(actor:string,id:string,operation:"publish"|"default"|"archive"){return withDatabase(db=>db.transaction(async tx=>{
 await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");await admin(tx,actor);
 const [b]=await tx.select().from(bosses).where(eq(bosses.id,z.uuid().parse(id))).for("update");if(!b)throw Error("Missing Boss");
 if(operation==="publish"){throw Error("Boss publication blocked until provider safety and configuration synchronization are verified");}
 if(operation==="default"){if(b.status!=="published")throw Error("Published Boss required");await tx.update(bosses).set({isDefault:false}).where(eq(bosses.isDefault,true));await tx.update(bosses).set({isDefault:true}).where(eq(bosses.id,id));}
 if(operation==="archive"){if(b.isDefault)throw Error("Select another default before archiving");const [active]=await tx.select({id:sessions.id}).from(sessions).where(and(eq(sessions.bossId,id),inArray(sessions.status,["pending","active","disconnected","ending"]))).limit(1);if(active)throw Error("Boss has unfinished sessions");await tx.update(bosses).set({status:"archived",archivedAt:new Date()}).where(eq(bosses.id,id));}
 await audit(tx,actor,operation,"boss",id);
 }));}
