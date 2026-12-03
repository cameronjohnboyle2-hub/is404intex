-- Admin permanent deletion of field reports, stories and inquiries.
-- Adds two small tables and ONLY the extra DELETE rights the backend needs. Audit rows stay append-only
-- (no UPDATE/DELETE for the application). Safe to run twice; run as the schema owner on an existing database.
-- Fresh installs get the same objects from 01-schema.sql and 03-aws-permissions.sql instead.
-- Rollback: 20261203_permanent_deletion_rollback.sql (removes the new tables and the DELETE rights).
BEGIN;

-- Keeps ONLY the random client ID of a deleted report (no narrative, no photos), so a phone that still has
-- the old report queued gets "this report was deleted" instead of silently creating it again.
CREATE TABLE IF NOT EXISTS srca_demo.deleted_field_report (
    client_id  text PRIMARY KEY CHECK (length(client_id) BETWEEN 1 AND 100),
    deleted_at timestamptz NOT NULL DEFAULT now()
);

-- One-time confirmations. Stored in the database (not server memory) so they work across several servers.
-- Only a hash of the token is kept; the token itself is shown once to the Admin who asked for it.
CREATE TABLE IF NOT EXISTS srca_demo.deletion_confirmation (
    token_hash  text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    record_kind text NOT NULL CHECK (record_kind IN ('field', 'story', 'inquiry')),
    record_id   text NOT NULL,
    staff_id    text NOT NULL REFERENCES srca_demo.staff(staff_id),
    session_key text NOT NULL,
    state_hash  text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz
);
ALTER TABLE srca_demo.deleted_field_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.deletion_confirmation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON srca_demo.deleted_field_report, srca_demo.deletion_confirmation FROM PUBLIC;

-- Rights for the backend login(s) that exist in this database (srca_app on AWS, service_role on Supabase).
DO $$
DECLARE
  who text; t text; op text;
  delete_tables text[] := ARRAY['field_entry','field_entry_detail','evidence','evidence_image','consent',
    'field_story_link','project_story_link','field_photo_link','photo','photo_image','story','content',
    'local_media_review','field_result','file_upload','sync_conflict','inquiry','inquiry_support_interest',
    'inquiry_pillar','inquiry_removal_request','local_notification_outbox','deletion_confirmation'];
BEGIN
  FOREACH who IN ARRAY ARRAY['srca_app','service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = who);
    FOREACH t IN ARRAY delete_tables LOOP
      EXECUTE format('GRANT SELECT, DELETE ON srca_demo.%I TO %I', t, who);
      IF who = 'srca_app' THEN
        FOREACH op IN ARRAY ARRAY['select','delete'] LOOP
          IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='srca_demo' AND tablename=t AND policyname='aws_backend_'||op) THEN
            EXECUTE format('CREATE POLICY %I ON srca_demo.%I FOR %s TO srca_app USING (true)', 'aws_backend_'||op, t, upper(op));
          END IF;
        END LOOP;
      END IF;
    END LOOP;
    EXECUTE format('GRANT SELECT, INSERT ON srca_demo.deleted_field_report TO %I', who);
    EXECUTE format('GRANT INSERT, UPDATE ON srca_demo.deletion_confirmation TO %I', who);
    IF who = 'srca_app' THEN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='srca_demo' AND tablename='deleted_field_report' AND policyname='aws_backend_select') THEN
        CREATE POLICY aws_backend_select ON srca_demo.deleted_field_report FOR SELECT TO srca_app USING (true);
        CREATE POLICY aws_backend_insert ON srca_demo.deleted_field_report FOR INSERT TO srca_app WITH CHECK (true);
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='srca_demo' AND tablename='deletion_confirmation' AND policyname='aws_backend_insert') THEN
        CREATE POLICY aws_backend_insert ON srca_demo.deletion_confirmation FOR INSERT TO srca_app WITH CHECK (true);
        CREATE POLICY aws_backend_update ON srca_demo.deletion_confirmation FOR UPDATE TO srca_app USING (true) WITH CHECK (true);
      END IF;
    END IF;
  END LOOP;
END $$;
COMMIT;
