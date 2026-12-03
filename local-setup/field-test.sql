-- Fresh local installs create the original name; run database/migrations/20261203_*.sql afterwards (the first renames this table to field_entry_detail).
-- Local fictional field workflow only; do not use this table for actual consent records.
-- One-to-one field-entry metadata with unique client IDs, request hashes, and explicit consent/share flags for local testing.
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
