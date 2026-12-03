-- One consent table for all four permissions. Extends srca_demo.consent; adds no second store.
--   record_activity         private permission to record the activity / evidence (report or evidence photo)
--   share_anonymous_result  permission to count the report in public, anonymous totals (report)
--   publish_story           permission to publish a story (story)
--   publish_photo           permission to publish an identifiable photograph (photo)
-- Existing photo/story consent rows are kept; only `purpose` is filled in from what they already point to.
-- Old yes/no checkboxes on field reports become rows marked origin = 'legacy_checkbox': unknown subject,
-- no guardian reference, recorded by the submitting employee when the report was received.
-- Nothing is invented: legacy rows can keep a report valid and private, but are never accepted for
-- public totals (see field-consent.js). Safe to run twice. Rollback: 20261203_consent_model_rollback.sql
BEGIN;

ALTER TABLE srca_demo.consent
  -- Deleting a report or evidence item removes the permissions recorded about it (the audit log keeps who did what).
  ADD COLUMN IF NOT EXISTS field_entry_id bigint REFERENCES srca_demo.field_entry(field_entry_id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS evidence_id bigint REFERENCES srca_demo.evidence(evidence_id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS purpose text,
  ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'recorded',
  ADD COLUMN IF NOT EXISTS withdrawn_by_staff_id text REFERENCES srca_demo.staff(staff_id),
  -- Created once per consent by the phone so an offline retry cannot add a second copy.
  ADD COLUMN IF NOT EXISTS client_consent_id text,
  -- A newer decision for the same purpose on the same report replaces the older row; the old row is kept as history.
  ADD COLUMN IF NOT EXISTS superseded_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS consent_client_consent_id_key ON srca_demo.consent (client_consent_id)
  WHERE client_consent_id IS NOT NULL;

-- Fill purpose for rows that already exist (photo or story targets).
UPDATE srca_demo.consent SET purpose = CASE WHEN photo_id IS NOT NULL THEN 'publish_photo' ELSE 'publish_story' END
 WHERE purpose IS NULL;

-- Older code inserts photo/story consent without purpose. Fill it from the target so those callers keep working.
CREATE OR REPLACE FUNCTION srca_demo.consent_default_purpose() RETURNS trigger AS $f$
BEGIN
  IF NEW.purpose IS NULL THEN
    NEW.purpose := CASE WHEN NEW.photo_id IS NOT NULL THEN 'publish_photo'
                        WHEN NEW.story_id IS NOT NULL THEN 'publish_story' END;
  END IF;
  RETURN NEW;
END $f$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS consent_default_purpose ON srca_demo.consent;
CREATE TRIGGER consent_default_purpose BEFORE INSERT ON srca_demo.consent
  FOR EACH ROW EXECUTE FUNCTION srca_demo.consent_default_purpose();

ALTER TABLE srca_demo.consent ALTER COLUMN purpose SET NOT NULL;

ALTER TABLE srca_demo.consent DROP CONSTRAINT IF EXISTS consent_check;
ALTER TABLE srca_demo.consent DROP CONSTRAINT IF EXISTS consent_one_target_check;
ALTER TABLE srca_demo.consent DROP CONSTRAINT IF EXISTS consent_purpose_check;
ALTER TABLE srca_demo.consent DROP CONSTRAINT IF EXISTS consent_origin_check;
-- Exactly one target, and the purpose must fit that target.
ALTER TABLE srca_demo.consent ADD CONSTRAINT consent_one_target_check CHECK (
  (field_entry_id IS NOT NULL)::int + (evidence_id IS NOT NULL)::int
  + (photo_id IS NOT NULL)::int + (story_id IS NOT NULL)::int = 1);
ALTER TABLE srca_demo.consent ADD CONSTRAINT consent_purpose_check CHECK (
  (purpose = 'record_activity'        AND (field_entry_id IS NOT NULL OR evidence_id IS NOT NULL))
  OR (purpose = 'share_anonymous_result' AND field_entry_id IS NOT NULL)
  OR (purpose = 'publish_story'       AND story_id IS NOT NULL)
  OR (purpose = 'publish_photo'       AND photo_id IS NOT NULL));
ALTER TABLE srca_demo.consent ADD CONSTRAINT consent_origin_check CHECK (origin IN ('recorded', 'legacy_checkbox'));

-- Legacy checkboxes -> honest historical rows (one per purpose per report). Deterministic ids make this repeatable.
INSERT INTO srca_demo.consent
  (consent_id, field_entry_id, purpose, origin, subject_ref, guardian_required, guardian_ref,
   recorded_by_staff_id, decision, recorded_at, method)
SELECT 'legacy-' || d.field_entry_id || '-record', d.field_entry_id, 'record_activity', 'legacy_checkbox',
       NULL, d.involves_child, NULL, e.entered_by_staff_id,
       CASE WHEN d.participant_consent AND (NOT d.involves_child OR d.guardian_consent) THEN 'granted' ELSE 'declined' END,
       e.field_received_at, 'legacy checkbox'
  FROM srca_demo.field_entry_detail d JOIN srca_demo.field_entry e USING (field_entry_id)
ON CONFLICT (consent_id) DO NOTHING;

INSERT INTO srca_demo.consent
  (consent_id, field_entry_id, purpose, origin, subject_ref, guardian_required, guardian_ref,
   recorded_by_staff_id, decision, recorded_at, method)
SELECT 'legacy-' || d.field_entry_id || '-share', d.field_entry_id, 'share_anonymous_result', 'legacy_checkbox',
       NULL, d.involves_child, NULL, e.entered_by_staff_id,
       CASE WHEN d.public_share AND (NOT d.involves_child OR d.guardian_consent) THEN 'granted' ELSE 'declined' END,
       e.field_received_at, 'legacy checkbox'
  FROM srca_demo.field_entry_detail d JOIN srca_demo.field_entry e USING (field_entry_id)
ON CONFLICT (consent_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS consent_field_entry_idx ON srca_demo.consent (field_entry_id) WHERE field_entry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS consent_evidence_idx ON srca_demo.consent (evidence_id) WHERE evidence_id IS NOT NULL;

COMMENT ON COLUMN srca_demo.field_entry_detail.participant_consent IS 'LEGACY historical checkbox. Not used for eligibility; see srca_demo.consent.';
COMMENT ON COLUMN srca_demo.field_entry_detail.guardian_consent IS 'LEGACY historical checkbox. Not used for eligibility; see srca_demo.consent.';
COMMENT ON COLUMN srca_demo.field_entry_detail.public_share IS 'LEGACY historical checkbox. Not used for eligibility; see srca_demo.consent.';

-- Databases that already ran the first version of this file: make sure the cascade is in place.
ALTER TABLE srca_demo.consent DROP CONSTRAINT IF EXISTS consent_field_entry_id_fkey,
  ADD CONSTRAINT consent_field_entry_id_fkey FOREIGN KEY (field_entry_id) REFERENCES srca_demo.field_entry(field_entry_id) ON DELETE CASCADE;
ALTER TABLE srca_demo.consent DROP CONSTRAINT IF EXISTS consent_evidence_id_fkey,
  ADD CONSTRAINT consent_evidence_id_fkey FOREIGN KEY (evidence_id) REFERENCES srca_demo.evidence(evidence_id) ON DELETE CASCADE;

COMMIT;
