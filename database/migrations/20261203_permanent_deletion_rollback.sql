-- Removes the deletion helper tables and the extra DELETE rights. Deleted records are NOT restored
-- (deletion is permanent; restore from a backup if needed).
BEGIN;
DO $$
DECLARE who text; t text;
  delete_tables text[] := ARRAY['field_entry','field_entry_detail','evidence','evidence_image','consent',
    'field_story_link','project_story_link','field_photo_link','photo','photo_image','story','content',
    'local_media_review','field_result','file_upload','sync_conflict','inquiry','inquiry_support_interest',
    'inquiry_pillar','inquiry_removal_request','local_notification_outbox'];
BEGIN
  FOREACH who IN ARRAY ARRAY['srca_app','service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = who);
    FOREACH t IN ARRAY delete_tables LOOP
      EXECUTE format('REVOKE DELETE ON srca_demo.%I FROM %I', t, who);
      IF who = 'srca_app' THEN EXECUTE format('DROP POLICY IF EXISTS aws_backend_delete ON srca_demo.%I', t); END IF;
    END LOOP;
  END LOOP;
END $$;
DROP TABLE IF EXISTS srca_demo.deletion_confirmation;
DROP TABLE IF EXISTS srca_demo.deleted_field_report;
COMMIT;
