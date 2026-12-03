-- Apply after 20261203_staff_access_requests.sql using the database provisioning administrator.
-- The application role needs private backend access for public requests and Admin review routes.
BEGIN;
GRANT SELECT, INSERT, UPDATE ON srca_demo.staff_access_request TO srca_app;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='srca_demo' AND tablename='staff_access_request' AND policyname='staff_access_request_backend_select') THEN
    EXECUTE 'CREATE POLICY staff_access_request_backend_select ON srca_demo.staff_access_request FOR SELECT TO srca_app USING (true)';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='srca_demo' AND tablename='staff_access_request' AND policyname='staff_access_request_backend_insert') THEN
    EXECUTE 'CREATE POLICY staff_access_request_backend_insert ON srca_demo.staff_access_request FOR INSERT TO srca_app WITH CHECK (true)';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='srca_demo' AND tablename='staff_access_request' AND policyname='staff_access_request_backend_update') THEN
    EXECUTE 'CREATE POLICY staff_access_request_backend_update ON srca_demo.staff_access_request FOR UPDATE TO srca_app USING (true) WITH CHECK (true)';
  END IF;
END $$;
COMMIT;
