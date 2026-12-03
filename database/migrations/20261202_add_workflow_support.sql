-- This PostgreSQL database migration adds private prototype workflow support tables. The runner owns the transaction so schema verification can fail atomically.
-- Add only the support tables used by the existing prototype workflows.
-- The migration runner supplies BEGIN/COMMIT and verifies the result.
-- No existing tables or application rows are changed.

-- Holds fictional visit details and consent flags keyed to a field entry; client IDs and request hashes support safe retries.
CREATE TABLE srca_demo.local_field_test_detail (
  field_entry_id bigint PRIMARY KEY REFERENCES srca_demo.field_entry(field_entry_id),
  client_id text NOT NULL UNIQUE,
  request_hash text NOT NULL,
  title text NOT NULL,
  community text NOT NULL,
  site text NOT NULL,
  participant_reference text,
  notes text,
  amount numeric(14,2),
  participant_consent boolean NOT NULL,
  involves_child boolean NOT NULL,
  guardian_consent boolean NOT NULL,
  public_share boolean NOT NULL,
  people_in_media boolean NOT NULL
);

-- Records the staff reviewer and consent fingerprint so changed permission cannot reuse an obsolete review.
CREATE TABLE srca_demo.local_media_review (
  media_kind text NOT NULL CHECK (media_kind IN ('story', 'photo')),
  media_id text NOT NULL,
  reviewed_by_staff_id text NOT NULL REFERENCES srca_demo.staff(staff_id),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  consent_fingerprint text,
  PRIMARY KEY (media_kind, media_id)
);

-- These are notification previews, not delivered emails.
-- Stores local acknowledgment/assignment previews with an explicit preview status, without claiming email delivery.
CREATE TABLE srca_demo.local_notification_outbox (
  notification_id text PRIMARY KEY,
  inquiry_id text NOT NULL REFERENCES srca_demo.inquiry(inquiry_id),
  kind text NOT NULL CHECK (kind IN ('acknowledgment', 'assignment')),
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivery_status text NOT NULL DEFAULT 'local_preview'
    CHECK (delivery_status = 'local_preview')
);

ALTER TABLE srca_demo.local_field_test_detail ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.local_media_review ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.local_notification_outbox ENABLE ROW LEVEL SECURITY;

-- Keep these private to backend connections. Never grant browser roles access.
REVOKE ALL ON TABLE
  srca_demo.local_field_test_detail,
  srca_demo.local_media_review,
  srca_demo.local_notification_outbox
FROM PUBLIC, anon, authenticated, service_role;

-- Match the existing server-role approach, with only the needed operations.
GRANT SELECT, INSERT ON srca_demo.local_field_test_detail TO service_role;
GRANT SELECT, INSERT, UPDATE ON srca_demo.local_media_review TO service_role;
GRANT SELECT, INSERT ON srca_demo.local_notification_outbox TO service_role;
