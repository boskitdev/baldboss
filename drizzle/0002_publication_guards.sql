CREATE FUNCTION baldboss_guard_criterion_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' AND OLD.status='published' THEN RAISE EXCEPTION 'Published criterion version is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.status='published' AND (NEW.published_at IS NULL OR length(trim(NEW.evaluation_instructions))=0 OR length(trim(NEW.research_instructions))=0 OR jsonb_typeof(NEW.required_context)<>'array' OR jsonb_array_length(NEW.required_context)=0 OR jsonb_typeof(NEW.scoring_bands)<>'array' OR jsonb_array_length(NEW.scoring_bands)=0 OR jsonb_typeof(NEW.evidence_policy)<>'object') THEN
  RAISE EXCEPTION 'Incomplete published criterion version' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER criterion_version_guard BEFORE INSERT OR UPDATE OR DELETE ON criterion_versions FOR EACH ROW EXECUTE FUNCTION baldboss_guard_criterion_version();
--> statement-breakpoint
CREATE FUNCTION baldboss_guard_rubric_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP <> 'INSERT' AND OLD.status='published' THEN RAISE EXCEPTION 'Published rubric version is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.status='published' THEN
  IF TG_OP='INSERT' OR NEW.published_at IS NULL OR length(trim(NEW.evaluation_instructions))=0 OR (SELECT coalesce(sum(weight_bps),0) FROM rubric_items WHERE rubric_version_id=NEW.id)<>10000 OR EXISTS (SELECT 1 FROM rubric_items i JOIN criterion_versions c ON c.id=i.criterion_version_id AND c.criterion_id=i.criterion_id WHERE i.rubric_version_id=NEW.id AND c.status<>'published') THEN
   RAISE EXCEPTION 'Published rubric requires published criteria and exactly 10000 bps' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rubric_version_guard BEFORE INSERT OR UPDATE OR DELETE ON rubric_versions FOR EACH ROW EXECUTE FUNCTION baldboss_guard_rubric_version();
--> statement-breakpoint
CREATE FUNCTION baldboss_guard_rubric_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE version_id uuid; version_status version_state;
BEGIN
 IF TG_OP='UPDATE' AND NEW.rubric_version_id<>OLD.rubric_version_id THEN RAISE EXCEPTION 'Move rubric items by creating a new draft item' USING ERRCODE='23514'; END IF;
 version_id:=CASE WHEN TG_OP='DELETE' THEN OLD.rubric_version_id ELSE NEW.rubric_version_id END;
 SELECT status INTO version_status FROM rubric_versions WHERE id=version_id FOR UPDATE;
 IF version_status='published' THEN RAISE EXCEPTION 'Published rubric items are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rubric_item_guard BEFORE INSERT OR UPDATE OR DELETE ON rubric_items FOR EACH ROW EXECUTE FUNCTION baldboss_guard_rubric_item();
--> statement-breakpoint
CREATE FUNCTION baldboss_guard_published_root() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='published' THEN
  IF TG_TABLE_NAME='criteria' THEN
   IF NOT EXISTS (SELECT 1 FROM criterion_versions WHERE id=NEW.current_version_id AND criterion_id=NEW.id AND status='published') THEN RAISE EXCEPTION 'Published criterion requires its published version' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='rubrics' THEN
   IF NOT EXISTS (SELECT 1 FROM rubric_versions WHERE id=NEW.current_version_id AND rubric_id=NEW.id AND status='published') THEN RAISE EXCEPTION 'Published rubric requires its published version' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='bosses' THEN
   IF NOT EXISTS (SELECT 1 FROM rubric_versions WHERE id=NEW.rubric_version_id AND status='published') THEN RAISE EXCEPTION 'Published Boss requires a published rubric version' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER criteria_published_guard BEFORE INSERT OR UPDATE ON criteria FOR EACH ROW EXECUTE FUNCTION baldboss_guard_published_root();
--> statement-breakpoint
CREATE TRIGGER rubrics_published_guard BEFORE INSERT OR UPDATE ON rubrics FOR EACH ROW EXECUTE FUNCTION baldboss_guard_published_root();
--> statement-breakpoint
CREATE TRIGGER bosses_published_guard BEFORE INSERT OR UPDATE ON bosses FOR EACH ROW EXECUTE FUNCTION baldboss_guard_published_root();
--> statement-breakpoint
CREATE FUNCTION baldboss_guard_ledger_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Usage ledger is append-only' USING ERRCODE='23514'; END $$;
--> statement-breakpoint
CREATE TRIGGER ledger_history_guard BEFORE UPDATE OR DELETE ON usage_ledger FOR EACH ROW EXECUTE FUNCTION baldboss_guard_ledger_history();
