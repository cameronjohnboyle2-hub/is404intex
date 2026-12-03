-- This PostgreSQL database migration adds salted staff credentials, normalized email uniqueness and generated staff IDs so the API can manage account access consistently.
-- Add staff logins and database-generated IDs without changing existing staff IDs.
-- Apply locally first. This file has not been applied to Supabase.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE SEQUENCE IF NOT EXISTS srca_demo.staff_id_seq;

-- Continue above existing ST<number> IDs and never move the sequence backward.
SELECT setval('srca_demo.staff_id_seq', GREATEST(
  (SELECT last_value FROM srca_demo.staff_id_seq),
  COALESCE((SELECT MAX(substring(staff_id FROM '^ST([0-9]+)$')::bigint)
    FROM srca_demo.staff WHERE staff_id ~ '^ST[0-9]+$'), 0)
), true);
ALTER TABLE srca_demo.staff ALTER COLUMN staff_id
  SET DEFAULT ('ST' || nextval('srca_demo.staff_id_seq')::text);

CREATE UNIQUE INDEX IF NOT EXISTS staff_email_unique
  ON srca_demo.staff (lower(trim(staff_email)))
  WHERE staff_email IS NOT NULL AND trim(staff_email) <> '';

-- Stores only salted password hashes for staff IDs, with cascade cleanup when an eligible staff record is deleted.
CREATE TABLE IF NOT EXISTS srca_demo.staff_login_credentials (
  staff_id text PRIMARY KEY REFERENCES srca_demo.staff(staff_id) ON DELETE CASCADE,
  password_salt text NOT NULL,
  password_hash text NOT NULL,
  password_changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE srca_demo.staff_login_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON srca_demo.staff_login_credentials FROM PUBLIC;
-- Hosted grants, if this migration is applied there later, remain backend-only.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON srca_demo.staff_login_credentials FROM anon;
    REVOKE ALL ON srca_demo.staff_login_credentials FROM authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON srca_demo.staff_login_credentials TO service_role;
    GRANT USAGE ON SEQUENCE srca_demo.staff_id_seq TO service_role;
  END IF;
END $$;
COMMIT;
