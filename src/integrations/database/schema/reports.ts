import { sql } from "drizzle-orm";
import { pgTable, uuid, text, integer, bigint, jsonb, boolean, numeric, unique, uniqueIndex, index, check, foreignKey, type AnyPgColumn } from "drizzle-orm/pg-core";
import { id, ts, created, reportStatus } from "./shared";
import { sid } from "./sessions";
import { assessments } from "./evaluation";
export const evaluationReports=pgTable("evaluation_reports",{id:id(),sessionId:sid().unique(),initialAssessmentId:uuid("initial_assessment_id"),finalAssessmentId:uuid("final_assessment_id"),status:reportStatus("status").notNull(),snapshot:jsonb("snapshot").notNull(),schemaVersion:integer("schema_version").notNull().default(1),finalizedAt:ts("finalized_at").notNull(),createdAt:created()},t=>[foreignKey({columns:[t.sessionId,t.initialAssessmentId],foreignColumns:[assessments.sessionId,assessments.id]}),foreignKey({columns:[t.sessionId,t.finalAssessmentId],foreignColumns:[assessments.sessionId,assessments.id]})]);
export const reportShares=pgTable("report_shares",{id:id(),reportId:uuid("report_id").notNull().references(()=>evaluationReports.id),tokenHash:text("token_hash").notNull().unique(),expiresAt:ts("expires_at"),revokedAt:ts("revoked_at"),createdAt:created()},t=>[index().on(t.reportId,t.revokedAt)]);
