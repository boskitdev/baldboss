import { pgTable, pgEnum, uuid, text, integer, timestamp, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
export const userRole=pgEnum("user_role",["user","admin"]);
export const userStatus=pgEnum("user_status",["active","blocked","deleted"]);
export const users=pgTable("users",{
 id:uuid("id").primaryKey().defaultRandom(),
 clerkUserId:text("clerk_user_id").notNull().unique(),
 email:text("email"),displayName:text("display_name"),
 role:userRole("role").notNull().default("user"),status:userStatus("status").notNull().default("active"),
 grantedSeconds:integer("granted_seconds").notNull().default(0),
 reservedSeconds:integer("reserved_seconds").notNull().default(0),
 chargedSeconds:integer("charged_seconds").notNull().default(0),
 deletedAt:timestamp("deleted_at",{withTimezone:true}),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
 updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow()
},t=>[check("users_counters_nonnegative",sql`${t.grantedSeconds} >= 0 AND ${t.reservedSeconds} >= 0 AND ${t.chargedSeconds} >= 0`)]);
