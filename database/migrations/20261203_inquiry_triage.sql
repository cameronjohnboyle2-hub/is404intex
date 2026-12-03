-- IS 403: isolate advisory AI output from authoritative inquiry data and deny browser roles access.
BEGIN;
CREATE TABLE IF NOT EXISTS srca_demo.inquiry_triage (
  inquiry_id text PRIMARY KEY REFERENCES srca_demo.inquiry(inquiry_id) ON DELETE CASCADE,
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object' AND octet_length(result::text) <= 16000),
  analyzed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE srca_demo.inquiry_triage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE srca_demo.inquiry_triage FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_app') THEN
    GRANT SELECT, INSERT ON TABLE srca_demo.inquiry_triage TO srca_app;
    DROP POLICY IF EXISTS inquiry_triage_app_select ON srca_demo.inquiry_triage;
    DROP POLICY IF EXISTS inquiry_triage_app_insert ON srca_demo.inquiry_triage;
    CREATE POLICY inquiry_triage_app_select ON srca_demo.inquiry_triage FOR SELECT TO srca_app USING (true);
    CREATE POLICY inquiry_triage_app_insert ON srca_demo.inquiry_triage FOR INSERT TO srca_app WITH CHECK (true);
  END IF;
END $$;
COMMIT;
