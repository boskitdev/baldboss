import "server-only";
import {and,eq,desc,sql,inArray,ne} from "drizzle-orm";
import {z} from "zod";
import {withDatabase} from "@/integrations/database/transaction.server";
import {users,criteria,criterionVersions,rubrics,rubricVersions,rubricItems,bosses,appConfig,auditLogs,sessions} from "@/integrations/database/schema";
import {criterionInput,rubricInput,bossInput} from "./studio-schema";
import {resolveMeetingPolicy} from "@/config/policies";
import {loadAssignedRubric} from "@/modules/bosses/assigned-rubric.server";
import {resolveStagePlan} from "@/config/stage-plan";
import {inspectAgent} from "@/modules/bosses/configuration";
import {getNapsterReadClient} from "@/integrations/napster/client.server";
type Db=Parameters<Parameters<typeof withDatabase>[0]>[0];
type Tx=Parameters<Parameters<Db["transaction"]>[0]>[0];
async function admin(tx:Tx,actorId:string){await tx.select().from(appConfig).where(eq(appConfig.id,"global")).for("update");const [u]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(actorId))).for("update");if(u?.status!=="active"||u.role!=="admin")throw Error("Administrator required");}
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
async function requirePublishedRubric(tx:Tx,id:string){const [r]=await tx.select({id:rubricVersions.id}).from(rubricVersions).innerJoin(rubrics,eq(rubrics.id,rubricVersions.rubricId)).where(and(eq(rubricVersions.id,id),eq(rubricVersions.status,"published"),eq(rubrics.status,"published")));if(!r)throw Error("Published rubric required");}
async function configurationWindow(tx:Tx,agentIds:string[],bossId?:string){
 const [g]=await tx.select().from(appConfig).where(eq(appConfig.id,"global"));
 if(!g||g.liveEnabled||(g.usagePolicy as {controlledTestEnabled?:boolean}).controlledTestEnabled)throw Error("Disable live admission before provider configuration changes");
 const [syncing]=await tx.select({id:bosses.id}).from(bosses).where(and(inArray(bosses.napsterAgentId,agentIds),sql`${bosses.researchConfig}->>'syncStatus'='synchronizing'`)).limit(1);if(syncing)throw Error("Provider synchronization in progress");
 const [active]=await tx.select({id:sessions.id}).from(sessions).where(and(inArray(sessions.status,["pending","active","disconnected","ending"]),sql`(${sessions.bossId}::text = ${bossId??""} OR ${sessions.configSnapshot}->'boss'->>'agentId' IN (${sql.join(agentIds.map(x=>sql`${x}`),sql`, `)}))`)).limit(1);
 if(active)throw Error("Boss or shared agent has unfinished sessions");return g;
}
export async function saveBoss(actor:string,input:unknown,id?:string){
 const v=bossInput.parse(input);
 const previous=await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);if(!id)return null;const [b]=await tx.select().from(bosses).where(eq(bosses.id,z.uuid().parse(id)));if(!b||b.status==="archived"||b.slug!==v.slug)throw Error("Boss unavailable");return b;}));
 // Published persona edits use the same verified synchronization service as Registry Sync.
 if(previous?.status==="published"&&previous.personaInstructions!==v.personaInstructions&&previous.napsterAgentId===v.napsterAgentId&&previous.avatarRef===v.avatarRef&&(previous.researchConfig as {enabled?:boolean}).enabled===v.researchConfig.enabled){return synchronizeBoss(actor,previous.id,{expectedRevision:previous.configRevision,personaInstructions:v.personaInstructions,stagePlan:v.meetingPolicyOverride.stagePlan,configuration:v});}
 const verified=inspectAgent(v,await getNapsterReadClient().getAgent(v.napsterAgentId));
 return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);
 const [current]=id?await tx.select().from(bosses).where(eq(bosses.id,id)).for("update"):[undefined];
 if(id&&(!current||!previous||current.configRevision!==previous.configRevision||current.status!==previous.status||current.slug!==v.slug))throw Error("Boss changed; reload");
 const g=await configurationWindow(tx,[...new Set([v.napsterAgentId,...(current?[current.napsterAgentId]:[])])],id);
 const effective=resolveMeetingPolicy(g.meetingPolicy,v.meetingPolicyOverride);const assigned=await loadAssignedRubric(tx,v.rubricVersionId);resolveStagePlan(effective.stagePlan,assigned.rubric.items);await requirePublishedRubric(tx,v.rubricVersionId);
 if(current?.status==="published"&&verified.researchConfig.syncStatus!=="matched")throw Error("Published configuration must match provider readback");
 const fields={...v,...verified};
 const [b]=id?await tx.update(bosses).set({...fields,configRevision:sql`${bosses.configRevision}+1`,updatedAt:new Date()}).where(eq(bosses.id,id)).returning():await tx.insert(bosses).values(fields).returning();
 await audit(tx,actor,"save-configuration","boss",b.id);return b;
 }));
}
export async function changeBossStatus(actor:string,id:string,operation:"publish"|"default"|"archive"){
 z.uuid().parse(id);
 let publication:{revision:number;verified:ReturnType<typeof inspectAgent>}|undefined;
 if(operation==="publish"){
  const b=await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [row]=await tx.select().from(bosses).where(eq(bosses.id,id));if(!row||row.status!=="draft")throw Error("Draft Boss required");return row;}));
  const input=bossInput.parse({slug:b.slug,displayName:b.displayName,description:b.description,specialization:b.specialization,napsterAgentId:b.napsterAgentId,avatarRef:b.avatarRef,personaInstructions:b.personaInstructions,rubricVersionId:b.rubricVersionId,researchConfig:{enabled:z.object({enabled:z.boolean()}).parse(b.researchConfig).enabled},meetingPolicyOverride:b.meetingPolicyOverride??{}});
  publication={revision:b.configRevision,verified:inspectAgent(input,await getNapsterReadClient().getAgent(b.napsterAgentId))};
  if(publication.verified.researchConfig.syncStatus!=="matched")throw Error("Provider configuration must match before publication");
 }
 return withDatabase(db=>db.transaction(async tx=>{
 await admin(tx,actor);
 const [b]=await tx.select().from(bosses).where(eq(bosses.id,id)).for("update");if(!b)throw Error("Missing Boss");if((b.researchConfig as {syncStatus?:string}).syncStatus==="synchronizing")throw Error("Provider synchronization in progress");
 if(operation==="publish"){
  if(!publication||b.status!=="draft"||b.configRevision!==publication.revision||!b.rubricVersionId)throw Error("Boss changed; reload");
  const g=await configurationWindow(tx,[b.napsterAgentId],id);resolveMeetingPolicy(g.meetingPolicy,b.meetingPolicyOverride);await requirePublishedRubric(tx,b.rubricVersionId);
  const [existing]=await tx.select({id:bosses.id}).from(bosses).where(eq(bosses.status,"published")).limit(1);
  // Catalog publication does not authorize any live connection.
  await tx.update(bosses).set({...publication.verified,status:"published",isDefault:!existing,configRevision:sql`${bosses.configRevision}+1`,updatedAt:new Date()}).where(eq(bosses.id,id));
 }
 if(operation==="default"){if(b.status!=="published")throw Error("Published Boss required");await tx.update(bosses).set({isDefault:false}).where(eq(bosses.isDefault,true));await tx.update(bosses).set({isDefault:true}).where(eq(bosses.id,id));}
 if(operation==="archive"){if(b.isDefault)throw Error("Select another default before archiving");const [active]=await tx.select({id:sessions.id}).from(sessions).where(and(eq(sessions.bossId,id),inArray(sessions.status,["pending","active","disconnected","ending"]))).limit(1);if(active)throw Error("Boss has unfinished sessions");await tx.update(bosses).set({status:"archived",archivedAt:new Date()}).where(eq(bosses.id,id));}
 await audit(tx,actor,operation,"boss",id);
 }));
}

export async function synchronizeBoss(actor:string,id:string,update?:{expectedRevision:number;personaInstructions:string;stagePlan:unknown;silenceDurationMs?:number;configuration?:z.infer<typeof bossInput>}){
 z.uuid().parse(id);
 const prior=await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [b]=await tx.select().from(bosses).where(eq(bosses.id,id)).for("update");if(!b||b.status==="archived")throw Error("Boss unavailable");const g=await configurationWindow(tx,[b.napsterAgentId],id);
 if(update){if(b.status!=="published"||b.configRevision!==update.expectedRevision||!b.rubricVersionId)throw Error("Boss revision changed");z.string().trim().min(1).max(16000).parse(update.personaInstructions);if(update.silenceDurationMs!==undefined)z.number().int().min(1500).max(3000).parse(update.silenceDurationMs);const config=update.configuration?bossInput.parse(update.configuration):null;if(config&&(config.slug!==b.slug||config.napsterAgentId!==b.napsterAgentId||config.avatarRef!==b.avatarRef||config.personaInstructions!==update.personaInstructions||config.researchConfig.enabled!==(b.researchConfig as {enabled?:boolean}).enabled))throw Error("Provider mapping changed; save separately");const rubricId=config?.rubricVersionId??b.rubricVersionId;const assigned=await loadAssignedRubric(tx,rubricId);await requirePublishedRubric(tx,rubricId);const effective=resolveMeetingPolicy(g.meetingPolicy,config?.meetingPolicyOverride??{...b.meetingPolicyOverride as object,stagePlan:update.stagePlan});resolveStagePlan(effective.stagePlan,assigned.rubric.items);}
 const [shared]=await tx.select({id:bosses.id}).from(bosses).where(and(eq(bosses.napsterAgentId,b.napsterAgentId),ne(bosses.id,id),inArray(bosses.status,["draft","published"]))).limit(1);if(shared)throw Error("Shared agent cannot be changed globally");
 await tx.update(bosses).set({researchConfig:{...b.researchConfig as object,syncStatus:"synchronizing"},updatedAt:new Date()}).where(eq(bosses.id,id));return b;}));
 const researchConfig=z.object({enabled:z.boolean()}).parse(prior.researchConfig),api=getNapsterReadClient();
 let verified:ReturnType<typeof inspectAgent>|undefined;
 try{const agent=await api.getAgent(prior.napsterAgentId);if(prior.avatarRef&&prior.avatarRef!==agent.companionId)throw Error("Companion mismatch");if(researchConfig.enabled&&agent.useWebSearch!==true)throw Error("Research enablement awaits bounded provider experiment");if(agent.disableIdleTimeout!==false||agent.mode!=="conversation"||!agent.voiceId)throw Error("Provider configuration unavailable");
 const personaInstructions=update?.personaInstructions??prior.personaInstructions;
 const oldTurn=agent.providerSettings?.turnDetection;let turnDetection=oldTurn;
 if(update){const current=inspectAgent({...prior,researchConfig},agent);if(current.researchConfig.syncStatus!=="matched")throw Error("Existing provider configuration drift");const old=update.silenceDurationMs===undefined?oldTurn:z.object({threshold:z.number(),prefix_padding_ms:z.number(),silence_duration_ms:z.number()}).passthrough().parse(oldTurn);
  let channel:unknown;try{channel=await api.getAgentChannel(agent.id);}catch(err){if((err as {status?:number}).status!==404)throw err;}
  if(channel!==undefined){const c=z.object({providerSettings:z.object({instructions:z.unknown().optional(),turnDetection:z.unknown().optional()}).passthrough().nullable().optional(),useWebSearch:z.boolean().nullable().optional()}).passthrough().parse(channel);if(c.providerSettings?.instructions!=null||c.providerSettings?.turnDetection!=null||c.useWebSearch===false)throw Error("WebRTC override requires separate review");}
  if(update.silenceDurationMs!==undefined)turnDetection={...old as object,silence_duration_ms:update.silenceDurationMs};
 }
 const patch={providerSettings:{...agent.providerSettings,instructions:personaInstructions,...(update?.silenceDurationMs!==undefined?{turnDetection}:{})},useWebSearch:researchConfig.enabled};
 const after=!update&&agent.providerSettings?.instructions===personaInstructions&&agent.useWebSearch===researchConfig.enabled?agent:await api.patchAgent(agent.id,patch);
 verified=inspectAgent({...prior,personaInstructions,researchConfig},after);if(verified.researchConfig.syncStatus!=="matched")throw Error("Readback mismatch");
 if(update){if(JSON.stringify(after.providerSettings?.turnDetection)!==JSON.stringify(turnDetection)||after.voiceId!==agent.voiceId||after.companionId!==agent.companionId||JSON.stringify(after.functions?.slice().sort())!==JSON.stringify(agent.functions?.slice().sort()))throw Error("Voice behavior readback mismatch");}
 }catch{await withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [b]=await tx.select().from(bosses).where(eq(bosses.id,id)).for("update");if(b?.configRevision===prior.configRevision&&(b.researchConfig as {syncStatus?:string}).syncStatus==="synchronizing"){await tx.update(bosses).set({researchConfig:{...prior.researchConfig as object,syncStatus:"synchronization-failed"},updatedAt:new Date()}).where(eq(bosses.id,id));await tx.insert(auditLogs).values({actorUserId:actor,actorType:"admin",action:"provider-sync",resourceType:"boss",resourceId:id,outcome:"unresolved"});}}));throw Error("Provider synchronization unresolved; last verified configuration retained");}
 return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [b]=await tx.select().from(bosses).where(eq(bosses.id,id)).for("update");if(!b||b.configRevision!==prior.configRevision||(b.researchConfig as {syncStatus?:string}).syncStatus!=="synchronizing"||!verified)throw Error("Configuration changed");const [saved]=await tx.update(bosses).set({... (update?.configuration?bossInput.parse(update.configuration):update?{personaInstructions:update.personaInstructions,meetingPolicyOverride:{...b.meetingPolicyOverride as object,stagePlan:update.stagePlan}}:{}),...verified,configRevision:b.configRevision+1,updatedAt:new Date()}).where(eq(bosses.id,id)).returning();await audit(tx,actor,update?"voice-behavior-sync":"provider-sync","boss",id);return saved;}));
}

/** Audited display metadata only; does not change persona, rubric, provider or timing. */
export async function updateBossPresentation(actor:string,id:string,expectedRevision:number,specialization:string){const niche=z.string().trim().min(1).max(150).parse(specialization);return withDatabase(db=>db.transaction(async tx=>{await admin(tx,actor);const [b]=await tx.select().from(bosses).where(eq(bosses.id,z.uuid().parse(id))).for("update");if(!b||b.status==="archived"||b.configRevision!==expectedRevision)throw Error("Boss changed; reload");await configurationWindow(tx,[b.napsterAgentId],id);await tx.update(bosses).set({specialization:niche,configRevision:b.configRevision+1,updatedAt:new Date()}).where(eq(bosses.id,id));await audit(tx,actor,"update-presentation","boss",id);}));}
