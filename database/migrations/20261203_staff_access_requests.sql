-- Public staff signups stay pending until an active Admin reviews them.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS srca_demo.staff_access_request (
  request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL CHECK (length(trim(first_name)) BETWEEN 1 AND 100),
  last_name text NOT NULL DEFAULT '' CHECK (length(last_name) <= 100),
  staff_email text NOT NULL CHECK (length(staff_email) <= 254),
  auth_provider text NOT NULL CHECK (auth_provider IN ('Password','Google','Facebook')),
  password_salt text,
  password_hash text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text REFERENCES srca_demo.staff(staff_id),
  created_staff_id text REFERENCES srca_demo.staff(staff_id),
  CHECK (
    (auth_provider='Password' AND password_salt IS NOT NULL AND password_hash IS NOT NULL)
    OR (auth_provider IN ('Google','Facebook') AND password_salt IS NULL AND password_hash IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_access_request_pending_email_unique
  ON srca_demo.staff_access_request (lower(trim(staff_email))) WHERE status='pending';
CREATE INDEX IF NOT EXISTS staff_access_request_pending_date_idx
  ON srca_demo.staff_access_request (requested_at) WHERE status='pending';
ALTER TABLE srca_demo.staff_access_request ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON srca_demo.staff_access_request FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON srca_demo.staff_access_request FROM anon, authenticated;
    GRANT SELECT, INSERT, UPDATE ON srca_demo.staff_access_request TO service_role;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='srca_app') THEN
    GRANT SELECT, INSERT, UPDATE ON srca_demo.staff_access_request TO srca_app;
    IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='srca_demo' AND tablename='staff_access_request' AND policyname='staff_access_request_backend_select') THEN
      EXECUTE 'CREATE POLICY staff_access_request_backend_select ON srca_demo.staff_access_request FOR SELECT TO srca_app USING (true)';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='srca_demo' AND tablename='staff_access_request' AND policyname='staff_access_request_backend_insert') THEN
      EXECUTE 'CREATE POLICY staff_access_request_backend_insert ON srca_demo.staff_access_request FOR INSERT TO srca_app WITH CHECK (true)';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='srca_demo' AND tablename='staff_access_request' AND policyname='staff_access_request_backend_update') THEN
      EXECUTE 'CREATE POLICY staff_access_request_backend_update ON srca_demo.staff_access_request FOR UPDATE TO srca_app USING (true) WITH CHECK (true)';
    END IF;
  END IF;
END $$;
COMMIT;
