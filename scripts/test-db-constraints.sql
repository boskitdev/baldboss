DO $test$
DECLARE
 u1 uuid; u2 uuid; b1 uuid; s1 uuid; s2 uuid; r1 uuid; r2 uuid; cv1 uuid; c1 uuid; c2 uuid; rv1 uuid; rv2 uuid; a1 uuid; pr1 uuid; pr2 uuid; ri1 uuid;
BEGIN
 BEGIN
  SELECT id,current_version_id INTO r1,rv1 FROM rubrics WHERE slug='product-idea-evaluation';
  SELECT id,criterion_id,criterion_version_id INTO ri1,c1,cv1 FROM rubric_items WHERE rubric_version_id=rv1 ORDER BY sort_order LIMIT 1;
  IF rv1 IS NULL OR cv1 IS NULL THEN RAISE EXCEPTION 'Seeded configuration required'; END IF;
  INSERT INTO users(clerk_user_id) VALUES('p1-isolated-'||gen_random_uuid()) RETURNING id INTO u1;
  INSERT INTO users(clerk_user_id) VALUES('p1-isolated-'||gen_random_uuid()) RETURNING id INTO u2;
  INSERT INTO criteria(slug,name) VALUES('p1-isolated-'||gen_random_uuid(),'Isolated test criterion') RETURNING id INTO c2;
  BEGIN
    INSERT INTO criteria(slug,name) SELECT slug,'Duplicate test' FROM criteria WHERE id=c1;
    RAISE EXCEPTION 'Expected duplicate slug rejection';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE criteria SET current_version_id=cv1 WHERE id=c2;
    RAISE EXCEPTION 'Expected foreign criterion pointer rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  INSERT INTO rubrics(slug,name,description) VALUES('p1-isolated-'||gen_random_uuid(),'Isolated test rubric','Isolated') RETURNING id INTO r2;
  INSERT INTO rubric_versions(rubric_id,version,name,description,evaluation_instructions) VALUES(r2,1,'Isolated draft','Isolated','Test publication') RETURNING id INTO rv2;
  BEGIN
    UPDATE rubrics SET current_version_id=rv1 WHERE id=r2;
    RAISE EXCEPTION 'Expected foreign rubric pointer rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO rubric_items(rubric_version_id,criterion_id,criterion_version_id,weight_bps,sort_order) VALUES(rv2,c1,cv1,10001,0);
    RAISE EXCEPTION 'Expected invalid weight rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO rubric_items(rubric_version_id,criterion_id,criterion_version_id,weight_bps,sort_order) VALUES(rv2,c1,cv1,9999,0);
  BEGIN
    UPDATE rubric_versions SET status='published',published_at=now() WHERE id=rv2;
    RAISE EXCEPTION 'Expected invalid weight sum rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE criterion_versions SET name='Illegal edit' WHERE id=cv1;
    RAISE EXCEPTION 'Expected immutable criterion version rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE rubric_items SET weight_bps=9999 WHERE id=ri1;
    RAISE EXCEPTION 'Expected immutable rubric item rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE users SET reserved_seconds=-1 WHERE id=u1;
    RAISE EXCEPTION 'Expected negative accounting rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO usage_ledger(user_id,entry_type,granted_delta_seconds,charged_delta_seconds,idempotency_key,reason,reason_code) VALUES(u1,'grant',600,1,gen_random_uuid()::text,'Isolated test','test');
    RAISE EXCEPTION 'Expected invalid ledger delta rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- Empty agent identifier is intentionally unusable; no provider is invoked.
  INSERT INTO bosses(slug,display_name,description,specialization,napster_agent_id,persona_instructions,rubric_version_id,status,is_default) VALUES('p1-isolated-'||gen_random_uuid(),'SQL fixture','','','','',rv1,'published',true) RETURNING id INTO b1;
  BEGIN
    INSERT INTO bosses(slug,display_name,description,specialization,napster_agent_id,persona_instructions,rubric_version_id,status,is_default) VALUES('p1-isolated-'||gen_random_uuid(),'SQL fixture','','','','',rv1,'published',true);
    RAISE EXCEPTION 'Expected duplicate default rejection';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO bosses(slug,display_name,description,specialization,napster_agent_id,persona_instructions,rubric_version_id,status,is_default) VALUES('p1-isolated-'||gen_random_uuid(),'SQL fixture','','','','',rv2,'published',false);
    RAISE EXCEPTION 'Expected unpublished rubric rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO sessions(user_id,boss_id,rubric_version_id,config_snapshot,admission_key,budget_pool,expires_at) VALUES(u1,b1,rv1,'{}',gen_random_uuid()::text,'public',now()) RETURNING id INTO s1;
  BEGIN
    INSERT INTO sessions(user_id,boss_id,rubric_version_id,config_snapshot,admission_key,budget_pool,expires_at) VALUES(u1,b1,rv1,'{}',gen_random_uuid()::text,'public',now());
    RAISE EXCEPTION 'Expected duplicate unfinished session rejection';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  INSERT INTO sessions(user_id,boss_id,rubric_version_id,config_snapshot,admission_key,budget_pool,expires_at) VALUES(u2,b1,rv1,'{}',gen_random_uuid()::text,'public',now()) RETURNING id INTO s2;
  INSERT INTO proposal_revisions(session_id,revision_no,kind,content,summary,frozen_at,timeline_cutoff) VALUES(s1,0,'original','{}','',now(),0) RETURNING id INTO pr1;
  INSERT INTO proposal_revisions(session_id,revision_no,kind,content,summary,frozen_at,timeline_cutoff) VALUES(s2,0,'original','{}','',now(),0) RETURNING id INTO pr2;
  BEGIN
    INSERT INTO assessments(session_id,rubric_version_id,proposal_revision_id,phase) VALUES(s1,rv1,pr2,'initial');
    RAISE EXCEPTION 'Expected cross-session proposal rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO assessments(session_id,rubric_version_id,proposal_revision_id,phase,score) VALUES(s1,rv1,pr1,'initial',101);
    RAISE EXCEPTION 'Expected invalid assessment score rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO assessments(session_id,rubric_version_id,proposal_revision_id,phase) VALUES(s1,rv1,pr1,'initial') RETURNING id INTO a1;
  BEGIN
    INSERT INTO assessment_items(assessment_id,rubric_version_id,rubric_item_id,status,score,rationale) VALUES(a1,rv1,ri1,'scored',-1,'');
    RAISE EXCEPTION 'Expected invalid criterion score rejection';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO usage_ledger(user_id,session_id,entry_type,reserved_delta_seconds,idempotency_key,reason,reason_code) VALUES(u2,s1,'reserve',10,gen_random_uuid()::text,'Isolated test','test');
    RAISE EXCEPTION 'Expected cross-user ledger rejection';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  RAISE EXCEPTION 'rollback successful fixtures' USING ERRCODE='PZ001';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
END
$test$;
