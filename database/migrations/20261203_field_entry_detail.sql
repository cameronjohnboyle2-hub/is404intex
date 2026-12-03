-- Make the report-details table a production table: local_field_test_detail -> field_entry_detail.
-- A rename keeps every row, the primary key, client_id (unique retry key), request_hash,
-- row-level security and grants, so phones that queued a report before this migration still
-- match their saved copy and are not duplicated. No data is copied, so there is one source of truth.
-- Safe to run twice. Stops if a different table already uses the new name.
-- Deployment order: backup -> this file -> start new code -> (later) 20261203_field_entry_detail_drop_compat.sql
-- Rollback: 20261203_field_entry_detail_rollback.sql
BEGIN;

DO $$
DECLARE
  old_kind "char"; new_kind "char";
BEGIN
  SELECT c.relkind INTO old_kind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'srca_demo' AND c.relname = 'local_field_test_detail';
  SELECT c.relkind INTO new_kind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'srca_demo' AND c.relname = 'field_entry_detail';

  IF new_kind = 'r' AND old_kind = 'r' THEN
    RAISE EXCEPTION 'Both local_field_test_detail and field_entry_detail are tables. Compare them by hand; nothing was changed.';
  ELSIF new_kind IS NOT NULL AND new_kind <> 'r' THEN
    RAISE EXCEPTION 'field_entry_detail exists but is not a table. Nothing was changed.';
  ELSIF new_kind = 'r' THEN
    RAISE NOTICE 'field_entry_detail already exists; rename already done.';
  ELSIF old_kind = 'r' THEN
    ALTER TABLE srca_demo.local_field_test_detail RENAME TO field_entry_detail;
    ALTER TABLE srca_demo.field_entry_detail RENAME CONSTRAINT local_field_test_detail_pkey TO field_entry_detail_pkey;
    ALTER TABLE srca_demo.field_entry_detail RENAME CONSTRAINT local_field_test_detail_client_id_key TO field_entry_detail_client_id_key;
    ALTER TABLE srca_demo.field_entry_detail RENAME CONSTRAINT local_field_test_detail_field_entry_id_fkey TO field_entry_detail_field_entry_id_fkey;
  ELSE
    RAISE EXCEPTION 'Neither table exists. Run the earlier workflow migrations first.';
  END IF;
END $$;

-- Temporary compatibility name so servers still running old code keep working during a rolling
-- deploy. It is a plain view (no copy of data). Remove it with ..._drop_compat.sql afterwards.
-- (Skipped when the rename was already done and the view or an old table is not present.)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'srca_demo' AND c.relname = 'local_field_test_detail') THEN
    CREATE VIEW srca_demo.local_field_test_detail WITH (security_invoker = true)
      AS SELECT * FROM srca_demo.field_entry_detail;
    -- Only the operations the old code used, and only for roles that exist here.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_app') THEN
      GRANT SELECT, INSERT ON srca_demo.local_field_test_detail TO srca_app;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT SELECT, INSERT ON srca_demo.local_field_test_detail TO service_role;
    END IF;
  END IF;
END $$;

COMMENT ON TABLE srca_demo.field_entry_detail IS
  'Details of each field report (client retry key, request hash, narrative, reference, amount). Legacy yes/no consent columns are historical attestations only; consent is read from srca_demo.consent.';

COMMIT;
