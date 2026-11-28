ALTER TABLE "assessments" ADD COLUMN "revision_no" integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "challenge" jsonb;
--> statement-breakpoint
ALTER TABLE "assessments" DROP CONSTRAINT "assessments_session_id_phase_unique";
--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_session_id_phase_revision_no_unique" UNIQUE("session_id","phase","revision_no");
--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessment_revision_shape" CHECK ("assessments"."revision_no" >= 0 and (("assessments"."revision_no" = 0 and "assessments"."challenge" is null) or ("assessments"."phase" = 'final' and "assessments"."revision_no" > 0 and "assessments"."challenge" is not null and jsonb_typeof("assessments"."challenge") = 'object')));
--> statement-breakpoint
CREATE FUNCTION baldboss_guard_assessment_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.finalized_at IS NOT NULL THEN RAISE EXCEPTION 'Finalized assessment is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER assessment_history_guard BEFORE UPDATE OR DELETE ON assessments FOR EACH ROW EXECUTE FUNCTION baldboss_guard_assessment_history();
--> statement-breakpoint
CREATE FUNCTION baldboss_guard_assessment_item_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM assessments WHERE id=OLD.assessment_id AND finalized_at IS NOT NULL) THEN RAISE EXCEPTION 'Finalized assessment items are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF EXISTS (SELECT 1 FROM assessments WHERE id=NEW.assessment_id AND finalized_at IS NOT NULL) THEN RAISE EXCEPTION 'Finalized assessment items are immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER assessment_item_history_guard BEFORE UPDATE OR DELETE ON assessment_items FOR EACH ROW EXECUTE FUNCTION baldboss_guard_assessment_item_history();
--> statement-breakpoint
CREATE FUNCTION baldboss_guard_report_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Published report is immutable' USING ERRCODE='23514'; END $$;
--> statement-breakpoint
CREATE TRIGGER report_history_guard BEFORE UPDATE OR DELETE ON evaluation_reports FOR EACH ROW EXECUTE FUNCTION baldboss_guard_report_history();
