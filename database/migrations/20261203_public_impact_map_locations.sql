INSERT INTO srca_demo.pillar (pillar_code, pillar_name, pillar_goal) VALUES
  ('education',   'Education',         'Support access to education'),
  ('basic-needs', 'Basic human needs', 'Support essential community needs'),
  ('livelihoods', 'Livelihoods',       'Support work and self-sufficiency')
ON CONFLICT (pillar_code) DO NOTHING;

-- Fictional demo projects with coordinates generalized to town and province.
INSERT INTO srca_demo.project (
  project_id, project_name, pillar_code, project_summary, project_publication_status,
  map_visible, map_location_name, map_latitude, map_longitude
) VALUES
  ('PUBLIC-MAP-EDU-HONIARA', 'Education support, Guadalcanal', 'education',
   'Demo location for education support in the Honiara area.',
   'published', true, 'Honiara, Guadalcanal', -9.430000, 159.950000),
  ('PUBLIC-MAP-WATER-AUKI', 'Safe water and sanitation, Malaita', 'basic-needs',
   'Demo location for safe water and sanitation in the Auki area.',
   'published', true, 'Auki, Malaita', -8.770000, 160.700000),
  ('PUBLIC-MAP-HOMES-GIZO', 'Safe homes, Western Province', 'basic-needs',
   'Demo location for safe housing in the Gizo area.',
   'published', true, 'Gizo, Western Province', -8.100000, 156.850000),
  ('PUBLIC-MAP-LIVE-KIRAKIRA', 'Livelihoods support, Makira', 'livelihoods',
   'Demo location for livelihoods support in the Kirakira area.',
   'published', true, 'Kirakira, Makira', -10.450000, 161.920000)
ON CONFLICT (project_id) DO NOTHING;
