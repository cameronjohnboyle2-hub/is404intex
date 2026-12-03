// The database preparation utility uses Node.js and PostgreSQL to copy local homepage text into shared test drafts without publishing it.
// User-approved copy of six text slots only, as unpublished drafts.
// Existing shared rows, photos, consent and publication states are preserved.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { createPool } = require('../database/connection');
const ids = ['LOCAL-MISSION', 'LOCAL-VISION', 'LOCAL-EDUCATION', 'LOCAL-BASIC-NEEDS', 'LOCAL-LIVELIHOODS', 'LOCAL-HOME-TEXT'];
// Copy eligible local homepage draft text to shared test drafts and close both database pools after completion.
async function main() {
  const local = createPool({ target: 'local' });
  const shared = createPool({ target: 'supabase' });
  let client;
  try {
    const { rows } = await local.query(`
      SELECT content_id, section_key, display_order, content_title,
        COALESCE(content_draft_text, content_live_text, '') AS body
      FROM srca_demo.content WHERE content_id = ANY($1::text[]) ORDER BY content_id
    `, [ids]);
    assert.equal(rows.length, 6);
    client = await shared.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query(`
      INSERT INTO srca_demo.page (page_id, page_key, page_name, url_slug)
      VALUES ('LOCAL-HOME-PAGE', 'local-home', 'Website homepage text', '/')
      ON CONFLICT (page_id) DO NOTHING
    `);
    const page = await client.query("SELECT page_key FROM srca_demo.page WHERE page_id='LOCAL-HOME-PAGE'");
    assert.equal(page.rows[0].page_key, 'local-home');
    let added = 0;
    for (const row of rows) {
      const result = await client.query(`
        INSERT INTO srca_demo.content
          (content_id, page_id, section_key, display_order, content_type, content_title,
           content_draft_text, content_draft_saved_at, content_publication_state)
        VALUES ($1, 'LOCAL-HOME-PAGE', $2, $3, 'text', $4, $5, now(), 'draft')
        ON CONFLICT (content_id) DO NOTHING
      `, [row.content_id, row.section_key, row.display_order, row.content_title, row.body]);
      added += result.rowCount;
    }
    await client.query('COMMIT');
    console.log(`Added ${added} unpublished text drafts; existing rows preserved.`);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    if (client) client.release();
    await local.end();
    await shared.end();
  }
}
main().catch(error => {
  console.error('Draft preparation failed:', error.code || 'VALIDATION_FAILED');
  process.exitCode = 1;
});
