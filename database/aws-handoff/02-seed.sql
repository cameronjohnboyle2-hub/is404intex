-- The deployment database seed uses PostgreSQL to create minimal fictional configuration and private draft text slots for a new installation; it does not create real beneficiary records or staff credentials.
-- Minimal new-installation configuration. No copied Supabase records or passwords.
-- New database only. Intentionally fails on duplicate IDs; do not reseed existing databases.
BEGIN;
INSERT INTO srca_demo.pillar(pillar_code,pillar_name,pillar_goal) VALUES
 ('education','Education','Support access to education'),
 ('basic-needs','Basic human needs','Support essential community needs'),
 ('livelihoods','Livelihoods','Support work and self-sufficiency');
INSERT INTO srca_demo.project(project_id,project_name,pillar_code,project_summary,project_publication_status,map_visible)
 VALUES ('AWS-FIELD-001','Field activity intake','education','Initial intake project; replace with approved project configuration.','draft',false);
INSERT INTO srca_demo.page(page_id,page_key,page_name,url_slug)
 VALUES ('LOCAL-HOME-PAGE','local-home','Website text','/');
INSERT INTO srca_demo.content(content_id,page_id,section_key,display_order,content_type,content_title,content_draft_text,content_publication_state) VALUES ('LOCAL-MISSION','LOCAL-HOME-PAGE','mission',0,'text','Mission','','draft');
INSERT INTO srca_demo.content(content_id,page_id,section_key,display_order,content_type,content_title,content_draft_text,content_publication_state) VALUES ('LOCAL-VISION','LOCAL-HOME-PAGE','vision',1,'text','Vision','','draft');
INSERT INTO srca_demo.content(content_id,page_id,section_key,display_order,content_type,content_title,content_draft_text,content_publication_state) VALUES ('LOCAL-EDUCATION','LOCAL-HOME-PAGE','education',2,'text','Education','','draft');
INSERT INTO srca_demo.content(content_id,page_id,section_key,display_order,content_type,content_title,content_draft_text,content_publication_state) VALUES ('LOCAL-BASIC-NEEDS','LOCAL-HOME-PAGE','basic-needs',3,'text','Basic human needs','','draft');
INSERT INTO srca_demo.content(content_id,page_id,section_key,display_order,content_type,content_title,content_draft_text,content_publication_state) VALUES ('LOCAL-LIVELIHOODS','LOCAL-HOME-PAGE','livelihoods',4,'text','Livelihoods','','draft');
INSERT INTO srca_demo.content(content_id,page_id,section_key,display_order,content_type,content_title,content_draft_text,content_publication_state) VALUES ('LOCAL-HOME-TEXT','LOCAL-HOME-PAGE','home-update',5,'text','Community update','','draft');
COMMIT;
