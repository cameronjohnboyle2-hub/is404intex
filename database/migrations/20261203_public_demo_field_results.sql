-- Shared test/demo database only. Requires the public impact-map demo projects.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('srca_demo.public_demo_field_results'));

INSERT INTO srca_demo.staff
  (staff_id, staff_first_name, staff_last_name, staff_email, staff_role, staff_access_active)
VALUES ('DEMO-PUBLIC-RESULTS', 'Demo', 'Seed', NULL, 'Admin', false)
ON CONFLICT (staff_id) DO NOTHING;

CREATE TEMP TABLE phase1_demo_results ON COMMIT DROP AS
SELECT ('00000000-0000-4000-a000-' || lpad((kind.uuid_base + series.n)::text, 12, '0'))::uuid AS offline_entry_uuid,
       kind.project_id, kind.entry_type, kind.client_prefix || lpad(series.n::text, 2, '0') AS client_id
FROM (VALUES
  ('PUBLIC-MAP-EDU-HONIARA', 'school_fee', 'demo-public-school-fee-', 100, 8),
  ('PUBLIC-MAP-WATER-AUKI', 'wash_station', 'demo-public-wash-station-', 200, 5)
) AS kind(project_id, entry_type, client_prefix, uuid_base, entry_count)
CROSS JOIN LATERAL generate_series(1, kind.entry_count) AS series(n)
WHERE NOT EXISTS (
  SELECT 1 FROM srca_demo.deleted_field_report deleted
  WHERE deleted.client_id = kind.client_prefix || lpad(series.n::text, 2, '0')
);

INSERT INTO srca_demo.field_entry
  (offline_entry_uuid, project_id, entered_by_staff_id, entry_type, activity_on,
   captured_at, last_edited_at, server_version, field_received_at, field_review_status,
   field_reviewed_by_staff_id, field_reviewed_at, field_rejection_reason, field_public_release_at)
SELECT offline_entry_uuid, project_id, 'DEMO-PUBLIC-RESULTS', entry_type, current_date,
       now(), now(), 1, now(), 'approved', 'DEMO-PUBLIC-RESULTS', now(), NULL, now()
FROM phase1_demo_results
ON CONFLICT (offline_entry_uuid) DO NOTHING;

INSERT INTO srca_demo.field_entry_detail
  (field_entry_id, client_id, request_hash, title, community, site, participant_reference,
   notes, amount, participant_consent, involves_child, guardian_consent, public_share, people_in_media)
SELECT e.field_entry_id, d.client_id, 'demo-public-seed',
       'Fictional demo ' || replace(d.entry_type, '_', '-') || ' record',
       'Fictional demo community', 'Fictional demo site', NULL, NULL, NULL,
       true, false, false, true, false
FROM phase1_demo_results d
JOIN srca_demo.field_entry e USING (offline_entry_uuid, project_id, entry_type)
WHERE e.entered_by_staff_id = 'DEMO-PUBLIC-RESULTS'
  AND e.field_reviewed_by_staff_id = 'DEMO-PUBLIC-RESULTS'
ON CONFLICT DO NOTHING;

CREATE TEMP TABLE phase1_demo_consents ON COMMIT DROP AS
SELECT e.field_entry_id, d.client_id, p.purpose,
       'intex-demo-' || d.client_id || '-' || p.purpose AS consent_id,
       'legacy-' || e.field_entry_id || '-' || p.legacy_suffix AS legacy_id
FROM phase1_demo_results d
JOIN srca_demo.field_entry e USING (offline_entry_uuid, project_id, entry_type)
JOIN srca_demo.field_entry_detail detail ON detail.field_entry_id = e.field_entry_id
CROSS JOIN (VALUES ('record_activity', 'record'), ('share_anonymous_result', 'share')) p(purpose, legacy_suffix)
WHERE e.entered_by_staff_id = 'DEMO-PUBLIC-RESULTS'
  AND e.field_reviewed_by_staff_id = 'DEMO-PUBLIC-RESULTS'
  AND e.field_review_status = 'approved' AND e.field_reviewed_at IS NOT NULL
  AND e.field_public_release_at IS NOT NULL
  AND detail.client_id = d.client_id AND detail.request_hash = 'demo-public-seed'
  AND detail.participant_consent AND detail.public_share
  AND NOT detail.involves_child AND NOT detail.people_in_media;

INSERT INTO srca_demo.consent
  (consent_id, field_entry_id, purpose, origin, subject_ref, guardian_required,
   guardian_ref, recorded_by_staff_id, decision, recorded_at, method, client_consent_id)
SELECT c.consent_id, c.field_entry_id, c.purpose, 'recorded', 'fictional-' || c.client_id, false,
       NULL, 'DEMO-PUBLIC-RESULTS', 'granted', now(), 'fictional test fixture', c.consent_id
FROM phase1_demo_consents c
WHERE NOT EXISTS (
  SELECT 1 FROM srca_demo.consent prior
  WHERE prior.field_entry_id = c.field_entry_id AND prior.purpose = c.purpose
    AND (prior.origin = 'recorded' OR prior.consent_id <> c.legacy_id
         OR prior.withdrawn_at IS NOT NULL OR prior.decision IS DISTINCT FROM 'granted')
)
ON CONFLICT DO NOTHING;

UPDATE srca_demo.consent legacy
SET superseded_at = now()
FROM phase1_demo_consents c
JOIN srca_demo.consent seeded ON seeded.consent_id = c.consent_id
  AND seeded.field_entry_id = c.field_entry_id AND seeded.purpose = c.purpose
  AND seeded.origin = 'recorded' AND seeded.recorded_by_staff_id = 'DEMO-PUBLIC-RESULTS'
  AND seeded.decision = 'granted' AND seeded.withdrawn_at IS NULL AND seeded.superseded_at IS NULL
WHERE legacy.consent_id = c.legacy_id AND legacy.field_entry_id = c.field_entry_id
  AND legacy.purpose = c.purpose AND legacy.origin = 'legacy_checkbox'
  AND legacy.recorded_by_staff_id = 'DEMO-PUBLIC-RESULTS' AND legacy.decision = 'granted'
  AND legacy.withdrawn_at IS NULL AND legacy.superseded_at IS NULL;
COMMIT;
