-- Shared test database only. Requires the public impact-map demo projects.
BEGIN;

INSERT INTO srca_demo.staff (
  staff_id, staff_first_name, staff_last_name, staff_email, staff_role, staff_access_active
) VALUES ('DEMO-PUBLIC-RESULTS', 'Demo', 'Seed', NULL, 'Admin', false)
ON CONFLICT (staff_id) DO NOTHING;

WITH demo_entries AS (
  SELECT
    ('00000000-0000-4000-a000-' || lpad((uuid_base + n)::text, 12, '0'))::uuid AS offline_entry_uuid,
    project_id,
    entry_type,
    client_prefix || lpad(n::text, 2, '0') AS client_id
  FROM (VALUES
    ('PUBLIC-MAP-EDU-HONIARA', 'school_fee', 'demo-public-school-fee-', 100, 8),
    ('PUBLIC-MAP-WATER-AUKI', 'wash_station', 'demo-public-wash-station-', 200, 5)
  ) AS kinds(project_id, entry_type, client_prefix, uuid_base, entry_count)
  CROSS JOIN LATERAL generate_series(1, entry_count) AS entries(n)
), inserted_entries AS (
  INSERT INTO srca_demo.field_entry (
    offline_entry_uuid, project_id, entered_by_staff_id, entry_type, activity_on,
    captured_at, last_edited_at, server_version, field_received_at, field_review_status,
    field_reviewed_by_staff_id, field_reviewed_at, field_rejection_reason, field_public_release_at
  )
  SELECT offline_entry_uuid, project_id, 'DEMO-PUBLIC-RESULTS', entry_type, CURRENT_DATE,
    now(), now(), 1, now(), 'approved', 'DEMO-PUBLIC-RESULTS', now(), NULL, now()
  FROM demo_entries
  ON CONFLICT (offline_entry_uuid) DO NOTHING
  RETURNING field_entry_id, offline_entry_uuid
), seed_parents AS (
  -- Newly inserted rows are visible here through RETURNING. The table scan finds earlier seed rows.
  SELECT field_entry_id, offline_entry_uuid FROM inserted_entries
  UNION ALL
  SELECT e.field_entry_id, e.offline_entry_uuid
  FROM srca_demo.field_entry e
  JOIN demo_entries d USING (offline_entry_uuid, project_id, entry_type)
  WHERE e.entered_by_staff_id = 'DEMO-PUBLIC-RESULTS'
)
INSERT INTO srca_demo.local_field_test_detail (
  field_entry_id, client_id, request_hash, title, community, site, participant_reference,
  notes, amount, participant_consent, involves_child, guardian_consent, public_share, people_in_media
)
SELECT e.field_entry_id, d.client_id, 'demo-public-seed',
  'Fictional demo ' || replace(d.entry_type, '_', '-') || ' record',
  'Fictional demo community', 'Fictional demo site', NULL, NULL, NULL,
  true, false, false, true, false
FROM seed_parents e
JOIN demo_entries d USING (offline_entry_uuid)
ON CONFLICT DO NOTHING;

COMMIT;
