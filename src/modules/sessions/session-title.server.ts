import "server-only";
import {and,eq} from "drizzle-orm";
import {withDatabase} from "@/integrations/database/transaction.server";
import {sessions,users,sessionEvents} from "@/integrations/database/schema";
import {activeLimit} from "./meeting-clock";
import {runtimeStageActions} from "./runtime-actions";
import {mergeSessionHistory,observations} from "./session-observations";
import {titleEligible} from "./title-policy";
import type {HistoryTurn} from "@/integrations/napster/contracts";
export async function setSessionTitle(binding:{ownerId:string;sessionId:string;connectionId:string},version:number,key:string,title:string,providerConversation?:HistoryTurn[]){
 return withDatabase(db=>db.transaction(async tx=>{const [u]=await tx.select().from(users).where(eq(users.id,binding.ownerId)).for("update");const [s]=await tx.select().from(sessions).where(and(eq(sessions.id,binding.sessionId),eq(sessions.userId,binding.ownerId),eq(sessions.providerConnectionId,binding.connectionId))).for("update");if(!s||u?.status!=="active"||s.status!=="active"||activeLimit(s)<=new Date()||!runtimeStageActions(s.configSnapshot,s.currentStage,s.processingState,s.contextState).includes("set_session_title"))throw Error("Title operation unavailable");
 const [prior]=await tx.select().from(sessionEvents).where(and(eq(sessionEvents.sessionId,s.id),eq(sessionEvents.idempotencyKey,key)));if(prior){if(prior.eventType!=="session_title_set"||(prior.payload as {title?:string}).title!==title)throw Error("Invocation conflict");return {accepted:true,sessionTitle:s.title};}
 if(s.rowVersion!==version)throw Error("Stale title operation");if(s.title===title)return {accepted:true,sessionTitle:s.title};const c=s.contextState as {titleRevision?:{count:number;lastUserAt:number};pitchCandidate?:unknown};const history=mergeSessionHistory(observations(c),providerConversation);const user=history.filter(t=>t.speaker==="user"),latest=user.at(-1)?.at??0;
 if(!titleEligible({title,brief:s.initialBrief,turns:user.map(t=>t.text),existing:s.title,revision:c.titleRevision,latestUserAt:latest}))return {accepted:false,sessionTitle:s.title,reason:"Wait until the actual idea is identified; only one material refinement is permitted."};
 await tx.insert(sessionEvents).values({sessionId:s.id,sequence:s.nextTimelineSequence,eventType:"session_title_set",stage:s.currentStage,processingState:s.processingState,idempotencyKey:key,payload:{title},occurredAt:new Date()});await tx.update(sessions).set({title,contextState:{...c,titleRevision:{count:(c.titleRevision?.count??0)+1,lastUserAt:latest}},rowVersion:s.rowVersion+1,nextTimelineSequence:s.nextTimelineSequence+1n,updatedAt:new Date()}).where(eq(sessions.id,s.id));return {accepted:true,sessionTitle:title};
 }));
}
