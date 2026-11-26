import { sql } from "drizzle-orm";
import { pgTable, pgEnum, uuid, text, integer, bigint, jsonb, timestamp, check, index, foreignKey } from "drizzle-orm/pg-core";
import { users } from "./users";
import { sessions } from "./sessions";
export const ledgerType=pgEnum("ledger_type",["grant","reserve","charge","release","adjustment"]);
export const usageLedger=pgTable("usage_ledger",{
 id:uuid("id").primaryKey().defaultRandom(),
 userId:uuid("user_id").notNull().references(()=>users.id),
 sessionId:uuid("session_id"),
 entryType:ledgerType("entry_type").notNull(),
 grantedDeltaSeconds:integer("granted_delta_seconds").notNull().default(0),
 reservedDeltaSeconds:integer("reserved_delta_seconds").notNull().default(0),
 chargedDeltaSeconds:integer("charged_delta_seconds").notNull().default(0),
 reservedDeltaMicrousd:bigint("reserved_delta_microusd",{mode:"bigint"}).notNull().default(sql`0`),
 chargedDeltaMicrousd:bigint("charged_delta_microusd",{mode:"bigint"}).notNull().default(sql`0`),
 idempotencyKey:text("idempotency_key").notNull().unique(),
 budgetPool:text("budget_pool"),
 providerReference:text("provider_reference"),
 metadata:jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
 reasonCode:text("reason_code").notNull().default("legacy"),
 reason:text("reason").notNull(),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow()
},t=>[foreignKey({columns:[t.sessionId,t.userId],foreignColumns:[sessions.id,sessions.userId]}),index("usage_user_idx").on(t.userId,t.createdAt),index("usage_session_idx").on(t.sessionId),index("usage_pool_created_idx").on(t.budgetPool,t.createdAt),index("usage_session_created_idx").on(t.sessionId,t.createdAt),check("usage_pool_check",sql`((${t.budgetPool} IS NULL OR ${t.budgetPool} IN ('public','reserve')) AND ((${t.reservedDeltaMicrousd}=0 AND ${t.chargedDeltaMicrousd}=0) OR ${t.budgetPool} IS NOT NULL))`),check("usage_delta_shape",sql`CASE ${t.entryType} WHEN 'grant' THEN ${t.grantedDeltaSeconds}>0 AND ${t.sessionId} IS NULL AND ${t.reservedDeltaSeconds}=0 AND ${t.chargedDeltaSeconds}=0 AND ${t.reservedDeltaMicrousd}=0 AND ${t.chargedDeltaMicrousd}=0 WHEN 'reserve' THEN ${t.sessionId} IS NOT NULL AND ${t.grantedDeltaSeconds}=0 AND ${t.reservedDeltaSeconds}>=0 AND ${t.reservedDeltaMicrousd}>=0 AND ${t.chargedDeltaSeconds}=0 AND ${t.chargedDeltaMicrousd}=0 AND (${t.reservedDeltaSeconds}>0 OR ${t.reservedDeltaMicrousd}>0) WHEN 'charge' THEN ${t.sessionId} IS NOT NULL AND ${t.grantedDeltaSeconds}=0 AND ${t.reservedDeltaSeconds}<=0 AND ${t.reservedDeltaMicrousd}<=0 AND ${t.chargedDeltaSeconds}>=0 AND ${t.chargedDeltaMicrousd}>=0 AND (${t.chargedDeltaSeconds}>0 OR ${t.chargedDeltaMicrousd}>0) WHEN 'release' THEN ${t.sessionId} IS NOT NULL AND ${t.grantedDeltaSeconds}=0 AND ${t.reservedDeltaSeconds}<=0 AND ${t.reservedDeltaMicrousd}<=0 AND ${t.chargedDeltaSeconds}=0 AND ${t.chargedDeltaMicrousd}=0 AND (${t.reservedDeltaSeconds}<0 OR ${t.reservedDeltaMicrousd}<0) ELSE true END`),check("usage_grant_positive",sql`${t.entryType} <> 'grant' OR (${t.grantedDeltaSeconds} > 0 AND ${t.sessionId} IS NULL)`)]);
