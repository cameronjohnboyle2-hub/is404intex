-- Default for the fixed homepage hero; preserve every existing editor record.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('simple-site-home-hero', 0));

INSERT INTO srca_demo.page (page_id, page_key, page_name, url_slug)
SELECT 'simple-site-home', 'simple-site-home', 'Home', '/'
WHERE NOT EXISTS (
  SELECT 1 FROM srca_demo.content WHERE content_id = 'simple-site-home-hero'
)
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM srca_demo.content WHERE content_id = 'simple-site-home-hero')
     AND NOT EXISTS (SELECT 1 FROM srca_demo.page WHERE url_slug = '/') THEN
    RAISE EXCEPTION 'Website homepage URL is not available.';
  END IF;
END $$;

INSERT INTO srca_demo.content
  (content_id, page_id, section_key, content_type, content_title, content_live_text,
   content_published_at, content_publication_state)
SELECT 'simple-site-home-hero', home.page_id, 'hero', 'text',
       'Locally led support for Solomon Islands families.',
       COALESCE((
         SELECT c.content_live_text
         FROM srca_demo.content c
         JOIN srca_demo.page legacy USING (page_id)
         WHERE legacy.page_key = 'local-home' AND c.section_key = 'mission'
           AND c.content_type = 'text' AND c.content_publication_state = 'published'
           AND c.content_withdrawn_at IS NULL AND c.content_published_at IS NOT NULL
         ORDER BY c.display_order DESC NULLS FIRST, c.content_id DESC LIMIT 1
       ), 'Solomon Rise and Care works alongside families and communities in the Solomon Islands through education, safe homes, clean water, and humanitarian support.'),
       clock_timestamp(), 'published'
FROM srca_demo.page home
WHERE home.url_slug = '/'
ON CONFLICT (content_id) DO NOTHING;
COMMIT;
