import "server-only";
import {and,eq,isNull,or,gt,desc} from "drizzle-orm";
import {z} from "zod";
import {getDatabase} from "@/integrations/database/client.server";
import {withDatabase} from "@/integrations/database/transaction.server";
import {evaluationReports,reportShares,sessions,users} from "@/integrations/database/schema";
import {projectReport} from "./projection";
import {newShareToken,tokenHash} from "./share-token";
export async function ownerReport(owner:string,session:string){const db=getDatabase();const [r]=await db.select({report:evaluationReports}).from(evaluationReports).innerJoin(sessions,eq(evaluationReports.sessionId,sessions.id)).innerJoin(users,eq(sessions.userId,users.id)).where(and(eq(sessions.id,z.uuid().parse(session)),eq(sessions.userId,z.uuid().parse(owner)),eq(users.status,"active")));return r?{id:r.report.id,projection:projectReport(r.report.snapshot,r.report.status)}:null;}
export async function sharedReport(token:string){const hash=tokenHash(token);if(!hash)return null;const [r]=await getDatabase().select({snapshot:evaluationReports.snapshot,status:evaluationReports.status}).from(reportShares).innerJoin(evaluationReports,eq(reportShares.reportId,evaluationReports.id)).where(and(eq(reportShares.tokenHash,hash),isNull(reportShares.revokedAt),or(isNull(reportShares.expiresAt),gt(reportShares.expiresAt,new Date()))));return r&&(r.snapshot as {privateRecoveredPitch?:boolean}).privateRecoveredPitch!==true?projectReport(r.snapshot,r.status):null;}
export async function createReportShare(owner:string,session:string,expiresDays:unknown){
 const days=z.union([z.literal(7),z.literal(30),z.null()]).parse(expiresDays),token=newShareToken(),hash=tokenHash(token)!;
 await withDatabase(db=>db.transaction(async tx=>{const [u]=await tx.select().from(users).where(eq(users.id,z.uuid().parse(owner))).for("update");if(u?.status!=="active")throw Error("Account unavailable");
 const [r]=await tx.select({id:evaluationReports.id,snapshot:evaluationReports.snapshot}).from(evaluationReports).innerJoin(sessions,eq(evaluationReports.sessionId,sessions.id)).where(and(eq(sessions.id,z.uuid().parse(session)),eq(sessions.userId,owner))).limit(1);if(!r||(r.snapshot as {privateRecoveredPitch?:boolean}).privateRecoveredPitch===true)throw Error("Report unavailable for sharing");
 await tx.insert(reportShares).values({reportId:r.id,tokenHash:hash,expiresAt:days===null?null:new Date(Date.now()+days*86400000)});}));
 return token;
}
export async function listReportShares(owner:string,session:string){const r=await ownerReport(owner,session);if(!r)return [];return getDatabase().select({id:reportShares.id,createdAt:reportShares.createdAt,expiresAt:reportShares.expiresAt,revokedAt:reportShares.revokedAt}).from(reportShares).where(eq(reportShares.reportId,r.id)).orderBy(desc(reportShares.createdAt));}
export async function revokeReportShare(owner:string,session:string,share:string){const r=await ownerReport(owner,session);if(!r)throw Error("Report unavailable");const [revoked]=await getDatabase().update(reportShares).set({revokedAt:new Date()}).where(and(eq(reportShares.id,z.uuid().parse(share)),eq(reportShares.reportId,r.id),isNull(reportShares.revokedAt))).returning({id:reportShares.id});if(!revoked)throw Error("Share unavailable");}
