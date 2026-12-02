-- Additive migration for configurable adaptive field capture beta.
-- Keeps custom capture templates, records, and private metrics isolated from
-- local_field_test_detail and public feeds.
-- Apply via `npm run setup:capture-local` on disposable local PostgreSQL first.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS srca_demo.capture_template (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  archived_at timestamptz,
  created_by text NOT NULL REFERENCES srca_demo.staff(staff_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS srca_demo.capture_template_version (
  id uuid PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES srca_demo.capture_template(id),
  version_no integer NOT NULL CHECK (version_no >= 1),
  state text NOT NULL CHECK (state IN ('draft', 'published')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  fields jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fields) = 'array'),
  created_by text NOT NULL REFERENCES srca_demo.staff(staff_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  published_by text REFERENCES srca_demo.staff(staff_id),
  UNIQUE (template_id, version_no),
  CHECK (
    (state = 'draft' AND published_at IS NULL AND published_by IS NULL) OR
    (state = 'published' AND published_at IS NOT NULL AND published_by IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS capture_template_one_draft_idx
  ON srca_demo.capture_template_version (template_id)
  WHERE state = 'draft';

CREATE TABLE IF NOT EXISTS srca_demo.capture_record (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('form', 'note')),
  template_version_id uuid REFERENCES srca_demo.capture_template_version(id),
  submitted_by text NOT NULL REFERENCES srca_demo.staff(staff_id),
  client_submission_id text NOT NULL CHECK (char_length(trim(client_submission_id)) BETWEEN 1 AND 128),
  request_hash text NOT NULL,
  visit_date date NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object'),
  note text,
  status text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  reviewed_by text REFERENCES srca_demo.staff(staff_id),
  reviewed_at timestamptz,
  review_reason text,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (submitted_by, client_submission_id),
  CHECK (
    (kind = 'form' AND template_version_id IS NOT NULL AND status IN ('pending', 'approved', 'rejected')) OR
    (kind = 'note' AND template_version_id IS NULL AND answers = '{}'::jsonb AND note IS NOT NULL AND char_length(trim(note)) BETWEEN 1 AND 2000 AND status IN ('pending', 'acknowledged'))
  ),
  CHECK (
    (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_reason IS NULL) OR
    (status = 'approved' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL) OR
    (status = 'rejected' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND review_reason IS NOT NULL AND char_length(trim(review_reason)) BETWEEN 1 AND 500) OR
    (status = 'acknowledged' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  CHECK (reviewed_by IS NULL OR reviewed_by <> submitted_by)
);

CREATE INDEX IF NOT EXISTS capture_record_reporting_idx
  ON srca_demo.capture_record (template_version_id, status, visit_date);

CREATE INDEX IF NOT EXISTS capture_record_queue_idx
  ON srca_demo.capture_record (received_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS srca_demo.capture_metric (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  template_id uuid NOT NULL REFERENCES srca_demo.capture_template(id),
  operation text NOT NULL CHECK (operation IN ('count', 'sum')),
  numeric_field_id uuid,
  group_by text NOT NULL CHECK (group_by IN ('none', 'choice', 'week', 'month')),
  group_field_id uuid,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by text NOT NULL REFERENCES srca_demo.staff(staff_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  CHECK ((operation = 'count' AND numeric_field_id IS NULL) OR (operation = 'sum' AND numeric_field_id IS NOT NULL)),
  CHECK ((group_by = 'choice' AND group_field_id IS NOT NULL) OR (group_by IN ('none', 'week', 'month') AND group_field_id IS NULL))
);

ALTER TABLE srca_demo.capture_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.capture_template_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.capture_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.capture_metric ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  srca_demo.capture_template,
  srca_demo.capture_template_version,
  srca_demo.capture_record,
  srca_demo.capture_metric
FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE
      srca_demo.capture_template,
      srca_demo.capture_template_version,
      srca_demo.capture_record,
      srca_demo.capture_metric
    FROM anon, authenticated;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON TABLE
      srca_demo.capture_template,
      srca_demo.capture_template_version,
      srca_demo.capture_record,
      srca_demo.capture_metric
    FROM service_role;
    GRANT SELECT, INSERT, UPDATE ON TABLE
      srca_demo.capture_template,
      srca_demo.capture_template_version,
      srca_demo.capture_record,
      srca_demo.capture_metric
    TO service_role;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'srca_app') THEN
    REVOKE ALL ON TABLE
      srca_demo.capture_template,
      srca_demo.capture_template_version,
      srca_demo.capture_record,
      srca_demo.capture_metric
    FROM srca_app;
    GRANT SELECT, INSERT, UPDATE ON TABLE
      srca_demo.capture_template,
      srca_demo.capture_template_version,
      srca_demo.capture_record,
      srca_demo.capture_metric
    TO srca_app;
  END IF;
END $$;

COMMIT;
