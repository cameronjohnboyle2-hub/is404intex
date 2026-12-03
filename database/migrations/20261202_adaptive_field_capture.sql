-- IS 403: Add private adaptive-capture storage and least-privilege runtime access in PostgreSQL.
-- Apply only after Website's schema and srca_app role exist; this migration creates no sample data.
-- The stable transaction lock serializes retries before object checks; incompatible named objects abort, never rebuild.

BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(hashtextextended('srnc.adaptive-field-capture.v1', 0));

DO $$
BEGIN
  IF to_regclass('srca_demo.staff') IS NULL OR to_regclass('srca_demo.audit_log') IS NULL THEN
    RAISE EXCEPTION 'Adaptive capture requires the Website staff and audit_log tables.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'srca_demo' AND c.relname = 'staff'
      AND a.attname = 'staff_id' AND a.atttypid = 'text'::regtype AND a.attnotnull
  ) THEN RAISE EXCEPTION 'srca_demo.staff.staff_id must be a non-null text key.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'srca_demo.staff'::regclass
      AND a.attname = 'staff_role' AND a.atttypid = 'text'::regtype AND a.attnum > 0 AND NOT a.attisdropped
  ) THEN RAISE EXCEPTION 'srca_demo.staff.staff_role must remain text and be normalized by the application.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con WHERE con.conrelid = 'srca_demo.staff'::regclass AND con.contype = 'p'
      AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'srca_demo.staff'::regclass AND attname = 'staff_id')]
  ) THEN RAISE EXCEPTION 'srca_demo.staff.staff_id must be the Website primary key.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_app') THEN
    RAISE EXCEPTION 'The Website srca_app runtime role must exist before capture migration.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'srca_demo.audit_log'::regclass
      AND a.attname = 'audit_id' AND a.atttypid = 'text'::regtype
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'srca_demo.audit_log'::regclass
      AND a.attname = 'actor_staff_id' AND a.atttypid = 'text'::regtype
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'srca_demo.audit_log'::regclass
      AND a.attname = 'occurred_at' AND a.atttypid = 'timestamptz'::regtype
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'srca_demo.audit_log'::regclass
      AND a.attname = 'details' AND a.atttypid = 'text'::regtype
  ) THEN RAISE EXCEPTION 'srca_demo.audit_log does not match the capture audit contract.'; END IF;
END $$;

CREATE TABLE IF NOT EXISTS srca_demo.capture_template (
  id uuid CONSTRAINT capture_template_pkey PRIMARY KEY,
  slug text NOT NULL CONSTRAINT capture_template_slug_key UNIQUE
    CONSTRAINT capture_template_slug_check CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  archived_at timestamptz,
  created_by text NOT NULL CONSTRAINT capture_template_created_by_fkey REFERENCES srca_demo.staff(staff_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS srca_demo.capture_template_version (
  id uuid CONSTRAINT capture_template_version_pkey PRIMARY KEY,
  template_id uuid NOT NULL CONSTRAINT capture_template_version_template_id_fkey REFERENCES srca_demo.capture_template(id),
  version_no integer NOT NULL CONSTRAINT capture_template_version_no_check CHECK (version_no >= 1),
  state text NOT NULL CONSTRAINT capture_template_version_state_check CHECK (state IN ('draft', 'published')),
  revision integer NOT NULL DEFAULT 1 CONSTRAINT capture_template_version_revision_check CHECK (revision >= 1),
  title text NOT NULL CONSTRAINT capture_template_version_title_check CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  fields jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT capture_template_version_fields_check CHECK (jsonb_typeof(fields) = 'array'),
  created_by text NOT NULL CONSTRAINT capture_template_version_created_by_fkey REFERENCES srca_demo.staff(staff_id),
  created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz,
  published_by text CONSTRAINT capture_template_version_published_by_fkey REFERENCES srca_demo.staff(staff_id),
  CONSTRAINT capture_template_version_template_version_key UNIQUE (template_id, version_no),
  CONSTRAINT capture_template_version_publish_check CHECK (
    (state = 'draft' AND published_at IS NULL AND published_by IS NULL) OR
    (state = 'published' AND published_at IS NOT NULL AND published_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS capture_template_one_draft_idx
  ON srca_demo.capture_template_version (template_id) WHERE state = 'draft';
CREATE TABLE IF NOT EXISTS srca_demo.capture_record (
  id uuid CONSTRAINT capture_record_pkey PRIMARY KEY,
  kind text NOT NULL CONSTRAINT capture_record_kind_check CHECK (kind IN ('form', 'note')),
  template_version_id uuid CONSTRAINT capture_record_template_version_id_fkey REFERENCES srca_demo.capture_template_version(id),
  submitted_by text NOT NULL CONSTRAINT capture_record_submitted_by_fkey REFERENCES srca_demo.staff(staff_id),
  client_submission_id text NOT NULL CONSTRAINT capture_record_client_submission_id_check CHECK (char_length(trim(client_submission_id)) BETWEEN 1 AND 128),
  request_hash text NOT NULL, visit_date date NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb CONSTRAINT capture_record_answers_check CHECK (jsonb_typeof(answers) = 'object'),
  note text, status text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CONSTRAINT capture_record_revision_check CHECK (revision >= 1),
  reviewed_by text CONSTRAINT capture_record_reviewed_by_fkey REFERENCES srca_demo.staff(staff_id),
  reviewed_at timestamptz, review_reason text, received_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT capture_record_idempotency_key UNIQUE (submitted_by, client_submission_id),
  CONSTRAINT capture_record_kind_status_check CHECK (
    (kind = 'form' AND template_version_id IS NOT NULL AND status IN ('pending', 'approved', 'rejected')) OR
    (kind = 'note' AND template_version_id IS NULL AND answers = '{}'::jsonb AND note IS NOT NULL
      AND char_length(trim(note)) BETWEEN 1 AND 2000 AND status IN ('pending', 'acknowledged'))),
  CONSTRAINT capture_record_review_state_check CHECK (
    (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_reason IS NULL) OR
    (status = 'approved' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL) OR
    (status = 'rejected' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND review_reason IS NOT NULL
      AND char_length(trim(review_reason)) BETWEEN 1 AND 500) OR
    (status = 'acknowledged' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  CONSTRAINT capture_record_independent_review_check CHECK (reviewed_by IS NULL OR reviewed_by <> submitted_by)
);
CREATE INDEX IF NOT EXISTS capture_record_reporting_idx ON srca_demo.capture_record (template_version_id, status, visit_date);
CREATE INDEX IF NOT EXISTS capture_record_queue_idx ON srca_demo.capture_record (received_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS srca_demo.capture_metric (
  id uuid CONSTRAINT capture_metric_pkey PRIMARY KEY,
  name text NOT NULL CONSTRAINT capture_metric_name_check CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  template_id uuid NOT NULL CONSTRAINT capture_metric_template_id_fkey REFERENCES srca_demo.capture_template(id),
  operation text NOT NULL CONSTRAINT capture_metric_operation_check CHECK (operation IN ('count', 'sum')),
  numeric_field_id uuid, group_by text NOT NULL CONSTRAINT capture_metric_group_by_check CHECK (group_by IN ('none', 'choice', 'week', 'month')),
  group_field_id uuid, revision integer NOT NULL DEFAULT 1 CONSTRAINT capture_metric_revision_check CHECK (revision >= 1),
  created_by text NOT NULL CONSTRAINT capture_metric_created_by_fkey REFERENCES srca_demo.staff(staff_id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), archived_at timestamptz,
  CONSTRAINT capture_metric_operation_field_check CHECK ((operation = 'count' AND numeric_field_id IS NULL) OR (operation = 'sum' AND numeric_field_id IS NOT NULL)),
  CONSTRAINT capture_metric_group_field_check CHECK ((group_by = 'choice' AND group_field_id IS NOT NULL) OR (group_by IN ('none', 'week', 'month') AND group_field_id IS NULL))
);

-- Reject IF NOT EXISTS drift instead of assuming that an object with the right name is compatible.
DO $$
DECLARE item record; actual_type text;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('capture_template','id','uuid'), ('capture_template','slug','text'), ('capture_template','archived_at','timestamptz'), ('capture_template','created_by','text'), ('capture_template','created_at','timestamptz'),
      ('capture_template_version','id','uuid'), ('capture_template_version','template_id','uuid'), ('capture_template_version','version_no','int4'), ('capture_template_version','state','text'), ('capture_template_version','revision','int4'), ('capture_template_version','title','text'), ('capture_template_version','fields','jsonb'), ('capture_template_version','created_by','text'), ('capture_template_version','created_at','timestamptz'), ('capture_template_version','published_at','timestamptz'), ('capture_template_version','published_by','text'),
      ('capture_record','id','uuid'), ('capture_record','kind','text'), ('capture_record','template_version_id','uuid'), ('capture_record','submitted_by','text'), ('capture_record','client_submission_id','text'), ('capture_record','request_hash','text'), ('capture_record','visit_date','date'), ('capture_record','answers','jsonb'), ('capture_record','note','text'), ('capture_record','status','text'), ('capture_record','revision','int4'), ('capture_record','reviewed_by','text'), ('capture_record','reviewed_at','timestamptz'), ('capture_record','review_reason','text'), ('capture_record','received_at','timestamptz'),
      ('capture_metric','id','uuid'), ('capture_metric','name','text'), ('capture_metric','template_id','uuid'), ('capture_metric','operation','text'), ('capture_metric','numeric_field_id','uuid'), ('capture_metric','group_by','text'), ('capture_metric','group_field_id','uuid'), ('capture_metric','revision','int4'), ('capture_metric','created_by','text'), ('capture_metric','created_at','timestamptz'), ('capture_metric','updated_at','timestamptz'), ('capture_metric','archived_at','timestamptz')
    ) AS expected(table_name, column_name, type_name)
  LOOP
    SELECT typ.typname INTO actual_type
    FROM pg_attribute a JOIN pg_type typ ON typ.oid = a.atttypid
    WHERE a.attrelid = to_regclass(format('srca_demo.%I', item.table_name))
      AND a.attname = item.column_name AND a.attnum > 0 AND NOT a.attisdropped;
    IF actual_type IS DISTINCT FROM item.type_name THEN
      RAISE EXCEPTION 'Capture object srca_demo.%.% has an incompatible or missing type.', item.table_name, item.column_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'srca_demo.capture_template_one_draft_idx'::regclass AND relkind = 'i')
    OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'srca_demo.capture_record_reporting_idx'::regclass AND relkind = 'i')
    OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'srca_demo.capture_record_queue_idx'::regclass AND relkind = 'i') THEN
    RAISE EXCEPTION 'A required capture index is missing or incompatible.';
  END IF;
  FOR item IN SELECT * FROM (VALUES
    ('capture_template','capture_template_pkey','p'), ('capture_template','capture_template_slug_key','u'), ('capture_template','capture_template_slug_check','c'), ('capture_template','capture_template_created_by_fkey','f'),
    ('capture_template_version','capture_template_version_pkey','p'), ('capture_template_version','capture_template_version_template_id_fkey','f'), ('capture_template_version','capture_template_version_no_check','c'), ('capture_template_version','capture_template_version_state_check','c'), ('capture_template_version','capture_template_version_revision_check','c'), ('capture_template_version','capture_template_version_title_check','c'), ('capture_template_version','capture_template_version_fields_check','c'), ('capture_template_version','capture_template_version_created_by_fkey','f'), ('capture_template_version','capture_template_version_published_by_fkey','f'), ('capture_template_version','capture_template_version_template_version_key','u'), ('capture_template_version','capture_template_version_publish_check','c'),
    ('capture_record','capture_record_pkey','p'), ('capture_record','capture_record_kind_check','c'), ('capture_record','capture_record_template_version_id_fkey','f'), ('capture_record','capture_record_submitted_by_fkey','f'), ('capture_record','capture_record_client_submission_id_check','c'), ('capture_record','capture_record_answers_check','c'), ('capture_record','capture_record_revision_check','c'), ('capture_record','capture_record_reviewed_by_fkey','f'), ('capture_record','capture_record_idempotency_key','u'), ('capture_record','capture_record_kind_status_check','c'), ('capture_record','capture_record_review_state_check','c'), ('capture_record','capture_record_independent_review_check','c'),
    ('capture_metric','capture_metric_pkey','p'), ('capture_metric','capture_metric_name_check','c'), ('capture_metric','capture_metric_template_id_fkey','f'), ('capture_metric','capture_metric_operation_check','c'), ('capture_metric','capture_metric_group_by_check','c'), ('capture_metric','capture_metric_revision_check','c'), ('capture_metric','capture_metric_created_by_fkey','f'), ('capture_metric','capture_metric_operation_field_check','c'), ('capture_metric','capture_metric_group_field_check','c')
  ) AS expected(table_name, constraint_name, constraint_type)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass(format('srca_demo.%I', item.table_name))
      AND conname = item.constraint_name AND contype = item.constraint_type AND convalidated) THEN
      RAISE EXCEPTION 'Capture constraint srca_demo.%.% is missing or incompatible.', item.table_name, item.constraint_name;
    END IF;
  END LOOP;
  IF position('reviewed_by <> submitted_by' IN pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conrelid = 'srca_demo.capture_record'::regclass AND conname = 'capture_record_independent_review_check'))) = 0 THEN
    RAISE EXCEPTION 'Capture records must retain their independent reviewer constraint.';
  END IF;
  IF position('submitted_by, client_submission_id' IN pg_get_constraintdef((SELECT oid FROM pg_constraint WHERE conrelid = 'srca_demo.capture_record'::regclass AND conname = 'capture_record_idempotency_key'))) = 0 THEN
    RAISE EXCEPTION 'Capture records must retain the per-staff idempotency key.';
  END IF;
END $$;

-- Preserve row-level security for every capture table before adding backend-only policies.
ALTER TABLE srca_demo.capture_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.capture_template_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.capture_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.capture_metric ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text; rel oid; role_oid oid; policy_name text; cmd "char"; pol oid;
BEGIN
  SELECT oid INTO role_oid FROM pg_roles WHERE rolname = 'srca_app';
  FOREACH t IN ARRAY ARRAY['capture_template','capture_template_version','capture_record','capture_metric'] LOOP
    rel := to_regclass(format('srca_demo.%I', t));
    IF rel IS NULL OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = rel) THEN
      RAISE EXCEPTION 'Capture table srca_demo.% is missing or has RLS disabled.', t;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conrelid = rel AND con.contype = 'p'
      AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = rel AND attname = 'id')]) THEN
      RAISE EXCEPTION 'Capture table srca_demo.% has an incompatible primary key.', t;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_policy p WHERE p.polrelid = rel
        AND (0::oid = ANY(p.polroles) OR role_oid = ANY(p.polroles))
        AND p.polname NOT IN (t || '_srca_app_select', t || '_srca_app_insert', t || '_srca_app_update')
    ) THEN RAISE EXCEPTION 'Unexpected PUBLIC or srca_app capture policy exists on srca_demo.%.', t; END IF;
    FOREACH cmd IN ARRAY ARRAY['r'::"char", 'a'::"char", 'w'::"char"] LOOP
      policy_name := t || CASE cmd WHEN 'r' THEN '_srca_app_select' WHEN 'a' THEN '_srca_app_insert' ELSE '_srca_app_update' END;
      SELECT oid INTO pol FROM pg_policy WHERE polrelid = rel AND polname = policy_name;
      IF pol IS NOT NULL THEN
        IF (SELECT polcmd <> cmd OR polroles <> ARRAY[role_oid] OR
            COALESCE(pg_get_expr(polqual, polrelid), '') <> CASE WHEN cmd = 'a' THEN '' ELSE 'true' END OR
            COALESCE(pg_get_expr(polwithcheck, polrelid), '') <> CASE WHEN cmd = 'r' THEN '' ELSE 'true' END FROM pg_policy WHERE oid = pol) THEN
          RAISE EXCEPTION 'Capture policy % on srca_demo.% is incompatible.', policy_name, t;
        END IF;
      ELSE
        IF cmd = 'r' THEN
          EXECUTE format('CREATE POLICY %I ON srca_demo.%I FOR SELECT TO srca_app USING (true)', policy_name, t);
        ELSIF cmd = 'a' THEN
          EXECUTE format('CREATE POLICY %I ON srca_demo.%I FOR INSERT TO srca_app WITH CHECK (true)', policy_name, t);
        ELSE
          EXECUTE format('CREATE POLICY %I ON srca_demo.%I FOR UPDATE TO srca_app USING (true) WITH CHECK (true)', policy_name, t);
        END IF;
      END IF;
      pol := NULL;
    END LOOP;
  END LOOP;
END $$;

-- Only the backend runtime role receives table access; staff capability checks remain in Express.
REVOKE ALL ON TABLE srca_demo.capture_template, srca_demo.capture_template_version, srca_demo.capture_record, srca_demo.capture_metric FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE srca_demo.capture_template, srca_demo.capture_template_version, srca_demo.capture_record, srca_demo.capture_metric FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE srca_demo.capture_template, srca_demo.capture_template_version, srca_demo.capture_record, srca_demo.capture_metric FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON TABLE srca_demo.capture_template, srca_demo.capture_template_version, srca_demo.capture_record, srca_demo.capture_metric FROM service_role;
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON TABLE srca_demo.capture_template, srca_demo.capture_template_version, srca_demo.capture_record, srca_demo.capture_metric TO srca_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['capture_template','capture_template_version','capture_record','capture_metric'] LOOP
    IF NOT has_table_privilege('srca_app', format('srca_demo.%I', t), 'SELECT')
      OR NOT has_table_privilege('srca_app', format('srca_demo.%I', t), 'INSERT')
      OR NOT has_table_privilege('srca_app', format('srca_demo.%I', t), 'UPDATE')
      OR has_table_privilege('srca_app', format('srca_demo.%I', t), 'DELETE')
      OR has_table_privilege('srca_app', format('srca_demo.%I', t), 'TRUNCATE') THEN
      RAISE EXCEPTION 'Capture runtime privileges for srca_demo.% do not match SELECT/INSERT/UPDATE only.', t;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AND EXISTS (
      SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
        AND (has_table_privilege(r.rolname, format('srca_demo.%I', t), 'SELECT')
          OR has_table_privilege(r.rolname, format('srca_demo.%I', t), 'INSERT')
          OR has_table_privilege(r.rolname, format('srca_demo.%I', t), 'UPDATE'))
    ) THEN RAISE EXCEPTION 'A Data API role retains access to srca_demo.%', t; END IF;
  END LOOP;
END $$;
COMMIT;
