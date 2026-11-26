CREATE TYPE "public"."publication_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."version_state" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TYPE "public"."speaker" AS ENUM('user', 'boss');--> statement-breakpoint
CREATE TYPE "public"."assessment_phase" AS ENUM('initial', 'final');--> statement-breakpoint
CREATE TYPE "public"."assessment_status" AS ENUM('pending', 'complete', 'partial', 'failed');--> statement-breakpoint
CREATE TYPE "public"."item_status" AS ENUM('scored', 'unknown', 'insufficient_evidence', 'not_applicable');--> statement-breakpoint
CREATE TYPE "public"."contribution_origin" AS ENUM('user', 'boss', 'collaborative', 'research');--> statement-breakpoint
CREATE TYPE "public"."contribution_kind" AS ENUM('revision', 'late_clarification', 'research_correction');--> statement-breakpoint
CREATE TYPE "public"."contribution_status" AS ENUM('proposed', 'accepted', 'rejected', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('complete', 'partial');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'blocked', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."ledger_type" AS ENUM('grant', 'reserve', 'charge', 'release', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."meeting_stage" AS ENUM('pitch', 'improvement', 'verdict');--> statement-breakpoint
CREATE TYPE "public"."processing_state" AS ENUM('idle', 'initial_assessment', 'final_assessment', 'finalizing');--> statement-breakpoint
CREATE TYPE "public"."session_status" AS ENUM('pending', 'active', 'disconnected', 'ending', 'completed', 'expired', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"email" text,
	"display_name" text,
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"status" "user_status" DEFAULT 'active' NOT NULL,
	"granted_seconds" integer DEFAULT 0 NOT NULL,
	"reserved_seconds" integer DEFAULT 0 NOT NULL,
	"charged_seconds" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_clerk_user_id_unique" UNIQUE("clerk_user_id"),
	CONSTRAINT "users_counters_nonnegative" CHECK ("users"."granted_seconds" >= 0 AND "users"."reserved_seconds" >= 0 AND "users"."charged_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"entry_type" "ledger_type" NOT NULL,
	"granted_delta_seconds" integer DEFAULT 0 NOT NULL,
	"reserved_delta_seconds" integer DEFAULT 0 NOT NULL,
	"charged_delta_seconds" integer DEFAULT 0 NOT NULL,
	"reserved_delta_microusd" bigint DEFAULT 0 NOT NULL,
	"charged_delta_microusd" bigint DEFAULT 0 NOT NULL,
	"idempotency_key" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_ledger_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "usage_grant_positive" CHECK ("usage_ledger"."entry_type" <> 'grant' OR ("usage_ledger"."granted_delta_seconds" > 0 AND "usage_ledger"."session_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "app_config" (
	"id" text PRIMARY KEY DEFAULT 'global' NOT NULL,
	"live_enabled" boolean DEFAULT false NOT NULL,
	"usage_policy" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"meeting_policy" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"public_budget_microusd" bigint DEFAULT 0 NOT NULL,
	"reserve_budget_microusd" bigint DEFAULT 0 NOT NULL,
	"public_reserved_microusd" bigint DEFAULT 0 NOT NULL,
	"public_charged_microusd" bigint DEFAULT 0 NOT NULL,
	"reserve_reserved_microusd" bigint DEFAULT 0 NOT NULL,
	"reserve_charged_microusd" bigint DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_config_singleton" CHECK ("app_config"."id"='global'),
	CONSTRAINT "app_config_counters" CHECK ("app_config"."public_budget_microusd">=0 AND "app_config"."reserve_budget_microusd">=0 AND "app_config"."public_reserved_microusd">=0 AND "app_config"."public_charged_microusd">=0 AND "app_config"."reserve_reserved_microusd">=0 AND "app_config"."reserve_charged_microusd">=0 AND "app_config"."revision">0)
);
--> statement-breakpoint
CREATE TABLE "assessment_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"rubric_item_id" uuid NOT NULL,
	"status" "item_status" NOT NULL,
	"score" numeric(5, 2),
	"rationale" text NOT NULL,
	"evidence_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recommendations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_items_assessment_id_rubric_item_id_unique" UNIQUE("assessment_id","rubric_item_id"),
	CONSTRAINT "item_score_status" CHECK (("assessment_items"."status"='scored' and "assessment_items"."score" is not null and "assessment_items"."score" between 0 and 100) or ("assessment_items"."status"<>'scored' and "assessment_items"."score" is null))
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"proposal_revision_id" uuid NOT NULL,
	"phase" "assessment_phase" NOT NULL,
	"status" "assessment_status" DEFAULT 'pending' NOT NULL,
	"score" numeric(5, 2),
	"coverage_bps" integer DEFAULT 0 NOT NULL,
	"verdict_code" text,
	"summary" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"finalized_at" timestamp with time zone,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessments_session_id_phase_unique" UNIQUE("session_id","phase"),
	CONSTRAINT "assessments_session_id_id_unique" UNIQUE("session_id","id"),
	CONSTRAINT "assessments_id_rubric_version_id_unique" UNIQUE("id","rubric_version_id"),
	CONSTRAINT "assessment_score_range" CHECK ("assessments"."score" between 0 and 100 and "assessments"."coverage_bps" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_type" text NOT NULL,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text,
	"request_id" text,
	"redacted_changes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_actor_type" CHECK ("audit_logs"."actor_type" in ('admin','system'))
);
--> statement-breakpoint
CREATE TABLE "bosses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"description" text NOT NULL,
	"specialization" text NOT NULL,
	"avatar_ref" text,
	"napster_agent_id" text NOT NULL,
	"persona_instructions" text NOT NULL,
	"rubric_version_id" uuid,
	"research_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"meeting_policy_override" jsonb,
	"status" "publication_status" DEFAULT 'draft' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"config_revision" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bosses_slug_unique" UNIQUE("slug"),
	CONSTRAINT "boss_publish_check" CHECK ((not "bosses"."is_default" or "bosses"."status"='published') and ("bosses"."status"<>'published' or "bosses"."rubric_version_id" is not null) and "bosses"."config_revision">0)
);
--> statement-breakpoint
CREATE TABLE "contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"origin" "contribution_origin" NOT NULL,
	"kind" "contribution_kind" DEFAULT 'revision' NOT NULL,
	"field_key" text NOT NULL,
	"before_value" jsonb,
	"after_value" jsonb,
	"status" "contribution_status" DEFAULT 'proposed' NOT NULL,
	"initiated_by" "speaker",
	"refined_by" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"affected_rubric_item_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"transcript_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"evidence_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"applied_revision_id" uuid,
	"resolved_at" timestamp with time zone,
	"supersedes_id" uuid,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contributions_session_id_id_unique" UNIQUE("session_id","id"),
	CONSTRAINT "contributions_session_id_idempotency_key_unique" UNIQUE("session_id","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" "publication_status" DEFAULT 'draft' NOT NULL,
	"current_version_id" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "criteria_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "criterion_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"criterion_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" "version_state" DEFAULT 'draft' NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"evaluation_instructions" text NOT NULL,
	"required_context" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"research_instructions" text NOT NULL,
	"scoring_bands" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"evidence_policy" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "criterion_versions_criterion_id_version_unique" UNIQUE("criterion_id","version"),
	CONSTRAINT "criterion_versions_criterion_id_id_unique" UNIQUE("criterion_id","id"),
	CONSTRAINT "criterion_version_positive" CHECK ("criterion_versions"."version">0)
);
--> statement-breakpoint
CREATE TABLE "evaluation_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"initial_assessment_id" uuid,
	"final_assessment_id" uuid,
	"status" "report_status" NOT NULL,
	"snapshot" jsonb NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"finalized_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluation_reports_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "proposal_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"kind" text NOT NULL,
	"content" jsonb NOT NULL,
	"summary" text NOT NULL,
	"frozen_at" timestamp with time zone NOT NULL,
	"timeline_cutoff" bigint NOT NULL,
	"source_message_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposal_revisions_session_id_revision_no_unique" UNIQUE("session_id","revision_no"),
	CONSTRAINT "proposal_revisions_session_id_id_unique" UNIQUE("session_id","id"),
	CONSTRAINT "proposal_revision_kind" CHECK (("proposal_revisions"."revision_no"=0 and "proposal_revisions"."kind"='original') or ("proposal_revisions"."revision_no">0 and "proposal_revisions"."kind"='revised'))
);
--> statement-breakpoint
CREATE TABLE "report_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_shares_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "research_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"stage" "meeting_stage" NOT NULL,
	"claim" text NOT NULL,
	"summary" text NOT NULL,
	"source_url" text,
	"source_title" text,
	"retrieved_at" timestamp with time zone,
	"verification_status" text NOT NULL,
	"provider_reference" text,
	"related_rubric_item_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "research_findings_session_id_id_unique" UNIQUE("session_id","id"),
	CONSTRAINT "research_findings_session_id_idempotency_key_unique" UNIQUE("session_id","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "rubric_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"criterion_id" uuid NOT NULL,
	"criterion_version_id" uuid NOT NULL,
	"weight_bps" integer NOT NULL,
	"group_name" text,
	"sort_order" integer NOT NULL,
	"configuration" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rubric_items_rubric_version_id_criterion_id_unique" UNIQUE("rubric_version_id","criterion_id"),
	CONSTRAINT "rubric_items_rubric_version_id_id_unique" UNIQUE("rubric_version_id","id"),
	CONSTRAINT "rubric_items_rubric_version_id_sort_order_unique" UNIQUE("rubric_version_id","sort_order"),
	CONSTRAINT "rubric_item_range" CHECK ("rubric_items"."weight_bps" between 1 and 10000 and "rubric_items"."sort_order">=0)
);
--> statement-breakpoint
CREATE TABLE "rubric_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rubric_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" "version_state" DEFAULT 'draft' NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"evaluation_instructions" text NOT NULL,
	"improvement_strategy" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"verdict_rules" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"report_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rubric_versions_rubric_id_version_unique" UNIQUE("rubric_id","version"),
	CONSTRAINT "rubric_versions_rubric_id_id_unique" UNIQUE("rubric_id","id"),
	CONSTRAINT "rubric_version_positive" CHECK ("rubric_versions"."version">0)
);
--> statement-breakpoint
CREATE TABLE "rubrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"status" "publication_status" DEFAULT 'draft' NOT NULL,
	"current_version_id" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rubrics_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "session_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"sequence" bigint NOT NULL,
	"event_type" text NOT NULL,
	"stage" "meeting_stage",
	"processing_state" "processing_state",
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"provider_event_id" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_events_session_id_sequence_unique" UNIQUE("session_id","sequence"),
	CONSTRAINT "session_events_session_id_idempotency_key_unique" UNIQUE("session_id","idempotency_key"),
	CONSTRAINT "session_events_session_id_provider_event_id_unique" UNIQUE("session_id","provider_event_id"),
	CONSTRAINT "event_sequence_positive" CHECK ("session_events"."sequence">0)
);
--> statement-breakpoint
CREATE TABLE "session_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"sequence" bigint NOT NULL,
	"speaker" "speaker" NOT NULL,
	"stage" "meeting_stage" NOT NULL,
	"content" text NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"provider_event_id" text,
	"interrupted" boolean DEFAULT false NOT NULL,
	"late_arrival" boolean DEFAULT false NOT NULL,
	"provider_order_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_messages_session_id_sequence_unique" UNIQUE("session_id","sequence"),
	CONSTRAINT "session_messages_session_id_id_unique" UNIQUE("session_id","id"),
	CONSTRAINT "session_messages_session_id_provider_event_id_unique" UNIQUE("session_id","provider_event_id"),
	CONSTRAINT "message_sequence_positive" CHECK ("session_messages"."sequence">0)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"boss_id" uuid NOT NULL,
	"rubric_version_id" uuid NOT NULL,
	"title" text,
	"status" "session_status" DEFAULT 'pending' NOT NULL,
	"current_stage" "meeting_stage" DEFAULT 'pitch' NOT NULL,
	"processing_state" "processing_state" DEFAULT 'idle' NOT NULL,
	"config_snapshot" jsonb NOT NULL,
	"context_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"initial_brief" text,
	"provider_connection_id" text,
	"provider_session_id" text,
	"admission_key" text NOT NULL,
	"row_version" integer DEFAULT 0 NOT NULL,
	"reserved_seconds" integer DEFAULT 0 NOT NULL,
	"consumed_seconds" integer DEFAULT 0 NOT NULL,
	"reserved_cost_microusd" bigint DEFAULT 0 NOT NULL,
	"charged_cost_microusd" bigint DEFAULT 0 NOT NULL,
	"budget_pool" text NOT NULL,
	"pitch_extensions" integer DEFAULT 0 NOT NULL,
	"next_timeline_sequence" bigint DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"stage_deadline_at" timestamp with time zone,
	"processing_deadline_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"provider_closed_at" timestamp with time zone,
	"reconciled_at" timestamp with time zone,
	"termination_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_provider_connection_id_unique" UNIQUE("provider_connection_id"),
	CONSTRAINT "sessions_provider_session_id_unique" UNIQUE("provider_session_id"),
	CONSTRAINT "sessions_user_id_admission_key_unique" UNIQUE("user_id","admission_key"),
	CONSTRAINT "sessions_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "sessions_id_rubric_version_id_unique" UNIQUE("id","rubric_version_id"),
	CONSTRAINT "session_counters" CHECK ("sessions"."reserved_seconds">=0 and "sessions"."consumed_seconds">=0 and "sessions"."reserved_cost_microusd">=0 and "sessions"."charged_cost_microusd">=0 and "sessions"."pitch_extensions">=0 and "sessions"."next_timeline_sequence">0 and "sessions"."budget_pool" in ('public','reserve'))
);
--> statement-breakpoint
ALTER TABLE "usage_ledger" ADD CONSTRAINT "usage_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_ledger" ADD CONSTRAINT "usage_ledger_session_id_user_id_sessions_id_user_id_fk" FOREIGN KEY ("session_id","user_id") REFERENCES "public"."sessions"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_items" ADD CONSTRAINT "assessment_items_assessment_id_rubric_version_id_assessments_id_rubric_version_id_fk" FOREIGN KEY ("assessment_id","rubric_version_id") REFERENCES "public"."assessments"("id","rubric_version_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_items" ADD CONSTRAINT "assessment_items_rubric_version_id_rubric_item_id_rubric_items_rubric_version_id_id_fk" FOREIGN KEY ("rubric_version_id","rubric_item_id") REFERENCES "public"."rubric_items"("rubric_version_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_session_id_rubric_version_id_sessions_id_rubric_version_id_fk" FOREIGN KEY ("session_id","rubric_version_id") REFERENCES "public"."sessions"("id","rubric_version_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_session_id_proposal_revision_id_proposal_revisions_session_id_id_fk" FOREIGN KEY ("session_id","proposal_revision_id") REFERENCES "public"."proposal_revisions"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bosses" ADD CONSTRAINT "bosses_rubric_version_id_rubric_versions_id_fk" FOREIGN KEY ("rubric_version_id") REFERENCES "public"."rubric_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_supersedes_id_contributions_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."contributions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_session_id_applied_revision_id_proposal_revisions_session_id_id_fk" FOREIGN KEY ("session_id","applied_revision_id") REFERENCES "public"."proposal_revisions"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_session_id_supersedes_id_contributions_session_id_id_fk" FOREIGN KEY ("session_id","supersedes_id") REFERENCES "public"."contributions"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_versions" ADD CONSTRAINT "criterion_versions_criterion_id_criteria_id_fk" FOREIGN KEY ("criterion_id") REFERENCES "public"."criteria"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_reports" ADD CONSTRAINT "evaluation_reports_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_reports" ADD CONSTRAINT "evaluation_reports_session_id_initial_assessment_id_assessments_session_id_id_fk" FOREIGN KEY ("session_id","initial_assessment_id") REFERENCES "public"."assessments"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_reports" ADD CONSTRAINT "evaluation_reports_session_id_final_assessment_id_assessments_session_id_id_fk" FOREIGN KEY ("session_id","final_assessment_id") REFERENCES "public"."assessments"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_revisions" ADD CONSTRAINT "proposal_revisions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_shares" ADD CONSTRAINT "report_shares_report_id_evaluation_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."evaluation_reports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_findings" ADD CONSTRAINT "research_findings_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric_items" ADD CONSTRAINT "rubric_items_rubric_version_id_rubric_versions_id_fk" FOREIGN KEY ("rubric_version_id") REFERENCES "public"."rubric_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric_items" ADD CONSTRAINT "rubric_items_criterion_id_criterion_version_id_criterion_versions_criterion_id_id_fk" FOREIGN KEY ("criterion_id","criterion_version_id") REFERENCES "public"."criterion_versions"("criterion_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rubric_versions" ADD CONSTRAINT "rubric_versions_rubric_id_rubrics_id_fk" FOREIGN KEY ("rubric_id") REFERENCES "public"."rubrics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_events" ADD CONSTRAINT "session_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_messages" ADD CONSTRAINT "session_messages_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_boss_id_bosses_id_fk" FOREIGN KEY ("boss_id") REFERENCES "public"."bosses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_rubric_version_id_rubric_versions_id_fk" FOREIGN KEY ("rubric_version_id") REFERENCES "public"."rubric_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "usage_user_idx" ON "usage_ledger" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "usage_session_idx" ON "usage_ledger" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "assessment_items_rubric_version_id_rubric_item_id_index" ON "assessment_items" USING btree ("rubric_version_id","rubric_item_id");--> statement-breakpoint
CREATE INDEX "assessments_session_id_proposal_revision_id_index" ON "assessments" USING btree ("session_id","proposal_revision_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_at_index" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_user_id_created_at_index" ON "audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_resource_type_resource_id_created_at_index" ON "audit_logs" USING btree ("resource_type","resource_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "one_default_boss" ON "bosses" USING btree ("is_default") WHERE "bosses"."is_default";--> statement-breakpoint
CREATE INDEX "bosses_rubric_version_id_index" ON "bosses" USING btree ("rubric_version_id");--> statement-breakpoint
CREATE INDEX "contributions_session_id_status_index" ON "contributions" USING btree ("session_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "one_original_proposal" ON "proposal_revisions" USING btree ("session_id") WHERE "proposal_revisions"."kind"='original';--> statement-breakpoint
CREATE INDEX "report_shares_report_id_revoked_at_index" ON "report_shares" USING btree ("report_id","revoked_at");--> statement-breakpoint
CREATE INDEX "research_findings_session_id_stage_index" ON "research_findings" USING btree ("session_id","stage");--> statement-breakpoint
CREATE INDEX "rubric_items_criterion_id_criterion_version_id_index" ON "rubric_items" USING btree ("criterion_id","criterion_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "one_unfinished_session_per_user" ON "sessions" USING btree ("user_id") WHERE "sessions"."status" in ('pending','active','disconnected','ending');--> statement-breakpoint
CREATE INDEX "sessions_user_id_created_at_index" ON "sessions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "sessions_status_expires_at_index" ON "sessions" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "sessions_boss_id_created_at_index" ON "sessions" USING btree ("boss_id","created_at");--> statement-breakpoint
CREATE INDEX "sessions_rubric_version_id_index" ON "sessions" USING btree ("rubric_version_id");