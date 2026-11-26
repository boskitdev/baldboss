import { sql } from "drizzle-orm";
import { pgTable, uuid, text, integer, bigint, jsonb, boolean, numeric, unique, uniqueIndex, index, check, foreignKey, type AnyPgColumn } from "drizzle-orm/pg-core";
import { id, ts, created, arr, meetingStage } from "./shared";
import { sid } from "./sessions";
export const researchFindings=pgTable("research_findings",{id:id(),sessionId:sid(),stage:meetingStage("stage").notNull(),claim:text("claim").notNull(),summary:text("summary").notNull(),sourceUrl:text("source_url"),sourceTitle:text("source_title"),retrievedAt:ts("retrieved_at"),verificationStatus:text("verification_status").notNull(),providerReference:text("provider_reference"),relatedRubricItemIds:arr("related_rubric_item_ids"),idempotencyKey:text("idempotency_key").notNull(),createdAt:created()},t=>[unique().on(t.sessionId,t.id),unique().on(t.sessionId,t.idempotencyKey),index().on(t.sessionId,t.stage)]);
