-- Undo 20261203_consent_model.sql. Removes the report/evidence consent rows (including legacy copies,
-- which can be regenerated from the unchanged checkbox columns) and restores the photo-or-story check.
BEGIN;
DELETE FROM srca_demo.consent WHERE field_entry_id IS NOT NULL OR evidence_id IS NOT NULL;
DROP TRIGGER IF EXISTS consent_default_purpose ON srca_demo.consent;
DROP FUNCTION IF EXISTS srca_demo.consent_default_purpose();
ALTER TABLE srca_demo.consent DROP CONSTRAINT IF EXISTS consent_one_target_check, DROP CONSTRAINT IF EXISTS consent_purpose_check, DROP CONSTRAINT IF EXISTS consent_origin_check;
DROP INDEX IF EXISTS srca_demo.consent_client_consent_id_key;
DROP INDEX IF EXISTS srca_demo.consent_field_entry_idx;
DROP INDEX IF EXISTS srca_demo.consent_evidence_idx;
ALTER TABLE srca_demo.consent DROP COLUMN IF EXISTS field_entry_id, DROP COLUMN IF EXISTS evidence_id, DROP COLUMN IF EXISTS purpose,
  DROP COLUMN IF EXISTS origin, DROP COLUMN IF EXISTS withdrawn_by_staff_id, DROP COLUMN IF EXISTS client_consent_id, DROP COLUMN IF EXISTS superseded_at;
ALTER TABLE srca_demo.consent ADD CONSTRAINT consent_check CHECK ((photo_id IS NOT NULL)::int + (story_id IS NOT NULL)::int = 1);
COMMIT;
