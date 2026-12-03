-- Removes the rights added by 20261203_runtime_grants_upgrade.sql. Run only if the matching application code
-- is also rolled back (the newer code needs these rights). Does not touch data.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_app') THEN RETURN; END IF;
  REVOKE UPDATE ON srca_demo.business, srca_demo.project FROM srca_app;
  DROP POLICY IF EXISTS aws_backend_update ON srca_demo.business;
  DROP POLICY IF EXISTS aws_backend_update ON srca_demo.project;
  REVOKE INSERT ON srca_demo.evidence FROM srca_app;
  DROP POLICY IF EXISTS aws_backend_insert ON srca_demo.evidence;
  REVOKE ALL ON srca_demo.photo_image, srca_demo.evidence_image FROM srca_app;
  REVOKE USAGE ON SEQUENCE srca_demo.evidence_evidence_id_seq FROM srca_app;
END $$;
COMMIT;
