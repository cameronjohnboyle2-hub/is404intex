-- Runtime-login (srca_app) rights that an EXISTING AWS database is missing compared with a fresh install of
-- database/aws-handoff/03-aws-permissions.sql. Needed for databases created from the earlier handoff
-- (for example Lex's RDS export of Dec 3 2026). Run as the schema owner AFTER these migrations:
--   business_map_visibility, photo_image_bytes, field_entry_detail, consent_model, field_consent_views,
--   audit_activity_index
-- and together with / after permanent_deletion. Safe to run twice. Never grants UPDATE/DELETE on audit_log.
-- It does nothing on databases that have no srca_app login (for example Supabase).
-- Rollback: see 20261203_runtime_grants_upgrade_rollback.sql.
BEGIN;
DO $$
DECLARE
  rule record; op text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_app') THEN
    RAISE NOTICE 'No srca_app login in this database; nothing to grant.';
    RETURN;
  END IF;
  -- table, privileges added by the newer application code (DELETE rights come from permanent_deletion).
  FOR rule IN SELECT * FROM (VALUES
      ('business',       ARRAY['select','update']),   -- map visibility editing
      ('project',        ARRAY['select','update']),
      ('evidence',       ARRAY['select','insert']),   -- private evidence upload
      ('photo_image',    ARRAY['select','insert']),   -- image bytes stored in PostgreSQL
      ('evidence_image', ARRAY['select','insert'])
    ) AS v(tbl, ops) LOOP
    CONTINUE WHEN to_regclass('srca_demo.' || rule.tbl) IS NULL;
    EXECUTE format('GRANT %s ON srca_demo.%I TO srca_app', array_to_string(rule.ops, ', '), rule.tbl);
    FOREACH op IN ARRAY rule.ops LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='srca_demo' AND tablename=rule.tbl AND policyname='aws_backend_'||op) THEN
        EXECUTE format(
          CASE op WHEN 'select' THEN 'CREATE POLICY %I ON srca_demo.%I FOR SELECT TO srca_app USING (true)'
                  WHEN 'insert' THEN 'CREATE POLICY %I ON srca_demo.%I FOR INSERT TO srca_app WITH CHECK (true)'
                  ELSE               'CREATE POLICY %I ON srca_demo.%I FOR UPDATE TO srca_app USING (true) WITH CHECK (true)' END,
          'aws_backend_' || op, rule.tbl);
      END IF;
    END LOOP;
  END LOOP;
  -- field_entry_detail keeps the rights the old name had; make sure the policies exist under the new name too.
  IF to_regclass('srca_demo.evidence_evidence_id_seq') IS NOT NULL THEN
    GRANT USAGE ON SEQUENCE srca_demo.evidence_evidence_id_seq TO srca_app;
  END IF;
END $$;
COMMIT;
