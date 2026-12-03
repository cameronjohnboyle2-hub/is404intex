-- One authoritative rule for report consent and public eligibility, as a function and two ordinary views.
-- Nothing is stored: every dashboard count, queue, public total and feed reads these, so they always agree.
-- Counts one row per report (the function aggregates consent rows inside, so several people or
-- several attachments can never multiply a report). Safe to run twice.
BEGIN;

-- State of one purpose for one report:
--   withdrawn   any row withdrawn          declined   any row not granted
--   missing     no rows                    incomplete a recorded child row lacks its guardian reference
--   legacy      only old checkboxes exist  recorded   every row is a recorded, granted, current permission
CREATE OR REPLACE FUNCTION srca_demo.report_consent_state(entry_id bigint, wanted text) RETURNS text
LANGUAGE sql STABLE AS $f$
  SELECT CASE
    WHEN count(*) = 0 THEN 'missing'
    WHEN count(*) FILTER (WHERE withdrawn_at IS NOT NULL) > 0 THEN 'withdrawn'
    WHEN count(*) FILTER (WHERE decision IS DISTINCT FROM 'granted') > 0 THEN 'declined'
    WHEN count(*) FILTER (WHERE origin = 'recorded' AND guardian_required IS TRUE
                                AND nullif(trim(guardian_ref), '') IS NULL) > 0 THEN 'incomplete'
    WHEN count(*) FILTER (WHERE origin = 'legacy_checkbox') > 0 THEN 'legacy'
    ELSE 'recorded' END
  FROM srca_demo.consent WHERE field_entry_id = entry_id AND purpose = wanted AND superseded_at IS NULL
$f$;

CREATE OR REPLACE VIEW srca_demo.field_entry_consent_status WITH (security_invoker = true) AS
SELECT e.field_entry_id,
       srca_demo.report_consent_state(e.field_entry_id, 'record_activity')        AS record_state,
       srca_demo.report_consent_state(e.field_entry_id, 'share_anonymous_result') AS share_state
  FROM srca_demo.field_entry e;

-- Reports that may count in public totals: approved by an Admin, released, and with a current
-- recorded permission to share anonymous results. Approval, release and consent stay separate gates.
CREATE OR REPLACE VIEW srca_demo.public_field_activity WITH (security_invoker = true) AS
SELECT e.*
  FROM srca_demo.field_entry e
  JOIN srca_demo.field_entry_consent_status s USING (field_entry_id)
 WHERE e.field_review_status = 'approved'
   AND e.field_public_release_at IS NOT NULL
   AND e.field_reviewed_at IS NOT NULL
   AND s.share_state = 'recorded'
   AND s.record_state IN ('recorded', 'legacy');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'srca_app') THEN
    GRANT SELECT ON srca_demo.field_entry_consent_status, srca_demo.public_field_activity TO srca_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT ON srca_demo.field_entry_consent_status, srca_demo.public_field_activity TO service_role;
  END IF;
END $$;
COMMIT;
