DO $seed$
DECLARE
  item record;
  criterion_id_var uuid;
  criterion_version_var uuid;
  rubric_id_var uuid;
  rubric_version_var uuid;
  inserted_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('baldboss-foundation-seed-v1'));
  INSERT INTO app_config(id,live_enabled,usage_policy,meeting_policy,public_budget_microusd,reserve_budget_microusd)
  VALUES ('global',false,
    '{"freeLifetimeSeconds":600,"maxConcurrentSessionsPerUser":1,"maxConcurrentSessionsGlobal":3,"minimumStartSeconds":null,"finalizationReserveSeconds":null}',
    '{"pitchSeconds":120,"pitchExtensionSeconds":60,"pitchMaxExtensions":3,"assessmentTargetSeconds":10,"assessmentHardTimeoutSeconds":30,"improvementSeconds":300,"verdictSeconds":30,"reconnectGraceSeconds":30,"pitchWarningSeconds":30}',
    120000000,30000000)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO rubrics(slug,name,description)
  VALUES ('product-idea-evaluation','Product Idea Evaluation','Configurable desirability, viability and feasibility evaluation.')
  ON CONFLICT (slug) DO NOTHING RETURNING id INTO rubric_id_var;
  -- Existing configuration belongs to administrators; do not edit it.
  IF rubric_id_var IS NULL THEN RETURN; END IF;

  INSERT INTO rubric_versions(rubric_id,version,name,description,evaluation_instructions,improvement_strategy,verdict_rules,report_config)
  VALUES(rubric_id_var,1,'Product Idea Evaluation','Evaluate the proposal using evidence and explicit uncertainty.',
    'Score each configured criterion independently. Distinguish assumptions, self-reported evidence, external evidence and validation. Do not invent research or score unknowns as zero.',
    '{"method":"prioritize-high-weight-weaknesses","maxPriorityImprovements":2}',
    '{"coverageRequiredBps":10000,"unknownPolicy":"withhold-total","notApplicablePolicy":"withhold-total","bands":[{"min":0,"max":49.99,"code":"rethink"},{"min":50,"max":74.99,"code":"refine"},{"min":75,"max":100,"code":"promising"}]}',
    '{"compareSameCriteriaOnly":true,"includeCoverage":true,"includeSources":true,"includeContributions":true}')
  RETURNING id INTO rubric_version_var;

  FOR item IN SELECT * FROM (VALUES
    (0,'customer-problem','Customer problem','Desirability','What concrete problem occurs, how often, and for whom?','Look for documented customer pain and existing workarounds.'),
    (1,'target-customer','Target customer','Desirability','Who is the initial customer and buyer, and how can they be reached?','Look for segment size, buyer behavior and accessible channels.'),
    (2,'market-demand','Market demand','Desirability','What evidence demonstrates willingness to adopt or pay?','Seek demand signals, customer interviews and relevant market evidence.'),
    (3,'differentiation','Differentiation','Desirability','Why would customers choose this over alternatives?','Compare relevant competitors and non-product substitutes.'),
    (4,'revenue-model','Revenue and sustainability','Viability','Who pays, how much, how often, and why?','Examine comparable pricing and willingness-to-pay evidence.'),
    (5,'unit-economics','Costs and unit economics','Viability','What are variable costs, acquisition costs and expected margins?','Look for defensible cost benchmarks and identify missing estimates.'),
    (6,'distribution','Distribution and growth','Viability','How will the first customers be acquired and retained?','Look for distribution constraints, channel economics and retention evidence.'),
    (7,'technical-feasibility','Technical feasibility','Feasibility','What must be built, integrated or validated to deliver the core value?','Check technical dependencies, availability and verified limitations.'),
    (8,'execution-capacity','Execution capacity','Feasibility','What resources, skills, milestones and time are needed?','Identify plausible resource requirements and execution bottlenecks.'),
    (9,'execution-risk','Execution and external risk','Feasibility','Which critical risks could prevent delivery or adoption, and how can they be tested?','Check material operational, regulatory and dependency risks.')
  ) AS x(position,slug,name,group_name,question,research)
  LOOP
    criterion_id_var := NULL;
    criterion_version_var := NULL;
    INSERT INTO criteria(slug,name,description) VALUES(item.slug,item.name,item.question)
    ON CONFLICT (slug) DO NOTHING RETURNING id INTO criterion_id_var;
    IF criterion_id_var IS NOT NULL THEN
      INSERT INTO criterion_versions(criterion_id,version,name,description,evaluation_instructions,required_context,research_instructions,scoring_bands,evidence_policy)
      VALUES(criterion_id_var,1,item.name,item.question,
        'Assess the proposal against this question. Explain the score using specific evidence and limitations: '||item.question,
        jsonb_build_array(jsonb_build_object('key',item.slug,'label',item.name,'question',item.question,'essential',true,'applicability','Explain if not applicable.')),
        item.research,
        '[{"min":0,"max":24.99,"description":"Materially deficient or contradicted by evidence"},{"min":25,"max":49.99,"description":"Weak or poorly substantiated"},{"min":50,"max":74.99,"description":"Plausible with remaining gaps"},{"min":75,"max":100,"description":"Strong, relevant and substantiated"}]',
        '{"allowUnknown":true,"allowNotApplicable":true,"requireRationale":true,"requireSourceForExternalClaim":true,"noFabricatedSources":true}')
      RETURNING id INTO criterion_version_var;
      UPDATE criterion_versions SET status='published',published_at=now() WHERE id=criterion_version_var;
      UPDATE criteria SET status='published',current_version_id=criterion_version_var,updated_at=now() WHERE id=criterion_id_var;
    ELSE
      SELECT c.id,v.id INTO criterion_id_var,criterion_version_var
      FROM criteria c JOIN criterion_versions v ON v.id=c.current_version_id AND v.criterion_id=c.id
      WHERE c.slug=item.slug AND c.status='published' AND v.status='published';
      IF criterion_version_var IS NULL THEN RAISE EXCEPTION 'Existing criterion % has no published current version',item.slug; END IF;
    END IF;
    INSERT INTO rubric_items(rubric_version_id,criterion_id,criterion_version_id,weight_bps,group_name,sort_order)
    VALUES(rubric_version_var,criterion_id_var,criterion_version_var,1000,item.group_name,item.position);
  END LOOP;
  SELECT sum(weight_bps) INTO inserted_count FROM rubric_items WHERE rubric_version_id=rubric_version_var;
  IF inserted_count IS DISTINCT FROM 10000 THEN RAISE EXCEPTION 'Invalid rubric weight total'; END IF;
  UPDATE rubric_versions SET status='published',published_at=now() WHERE id=rubric_version_var;
  UPDATE rubrics SET status='published',current_version_id=rubric_version_var,updated_at=now() WHERE id=rubric_id_var;
END
$seed$;
