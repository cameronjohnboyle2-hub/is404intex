-- The local field database fixture uses PostgreSQL to keep fictional capture details separate from the existing field-entry table for workflow testing.
-- Local fictional field workflow only; do not use this table for actual consent records.
-- Holds fictional visit details and consent flags keyed to a field entry; client IDs and request hashes support safe retries.
CREATE TABLE IF NOT EXISTS srca_demo.local_field_test_detail (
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
