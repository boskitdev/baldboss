import { sql } from "drizzle-orm";
import { pgTable, uuid, text, integer, bigint, jsonb, boolean, numeric, unique, uniqueIndex, index, check, foreignKey, type AnyPgColumn } from "drizzle-orm/pg-core";
import { id, created, obj } from "./shared";
import { users } from "./users";
export const auditLogs=pgTable("audit_logs",{id:id(),actorUserId:uuid("actor_user_id").references(()=>users.id),actorType:text("actor_type").notNull(),action:text("action").notNull(),resourceType:text("resource_type").notNull(),resourceId:text("resource_id"),requestId:text("request_id"),redactedChanges:obj("redacted_changes"),outcome:text("outcome").notNull(),createdAt:created()},t=>[index().on(t.createdAt),index().on(t.actorUserId,t.createdAt),index().on(t.resourceType,t.resourceId,t.createdAt),check("audit_actor_type",sql`${t.actorType} in ('admin','system')`)]);
