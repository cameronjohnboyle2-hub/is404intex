-- Undo 20261203_field_entry_detail.sql (and the consent migration must be rolled back first).
-- Data is kept; only the name changes back.
BEGIN;
DROP VIEW IF EXISTS srca_demo.local_field_test_detail;
ALTER TABLE srca_demo.field_entry_detail RENAME TO local_field_test_detail;
ALTER TABLE srca_demo.local_field_test_detail RENAME CONSTRAINT field_entry_detail_pkey TO local_field_test_detail_pkey;
ALTER TABLE srca_demo.local_field_test_detail RENAME CONSTRAINT field_entry_detail_client_id_key TO local_field_test_detail_client_id_key;
ALTER TABLE srca_demo.local_field_test_detail RENAME CONSTRAINT field_entry_detail_field_entry_id_fkey TO local_field_test_detail_field_entry_id_fkey;
COMMENT ON TABLE srca_demo.local_field_test_detail IS NULL;
COMMIT;
