// Focused public impact-feed check against Supabase. Every fictional row rolls back.
require('dotenv').config({ quiet: true });
process.env.DATABASE_TARGET = 'supabase';
process.env.ENABLE_SUPABASE_LOCAL_TESTING = 'true';
process.env.HOST = '127.0.0.1';
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createPool, applicationConnectionOptions } = require('../database/connection');
const { localInquiryRouter } = require('../local-inquiries');

async function main() {
  applicationConnectionOptions();
  const pool = createPool({ target: 'supabase' });
  const db = await pool.connect();
  const token = randomUUID();
  const businessId = `impact-business-${token}`;
  const draftBusinessId = `impact-draft-business-${token}`;
  const projectId = `impact-project-${token}`;
  let server;
  try {
    await db.query('BEGIN');
    await db.query(`INSERT INTO srca_demo.business
      (map_business_id, map_business_name, map_location_name, map_latitude, map_longitude, map_visible)
      VALUES ($1, 'Fictional public business', 'Fictional district', -9.42, 160.22, true),
             ($2, 'Fictional draft business', 'Fictional district', -9.42, 160.22, true)`,
    [businessId, draftBusinessId]);
    await db.query(`INSERT INTO srca_demo.content
      (content_id, content_type, content_title, content_business_id, content_live_text,
       content_publication_state, content_published_at)
      VALUES ($1, 'text', 'Fictional business detail', $2, 'Approved fictional business details.', 'published', now()),
             ($3, 'text', 'Private draft detail', $4, 'This draft must remain private.', 'draft', NULL)`,
    [`impact-content-${token}`, businessId, `impact-draft-content-${token}`, draftBusinessId]);
    await db.query(`INSERT INTO srca_demo.project
      (project_id, project_name, project_summary, project_publication_status,
       map_visible, map_location_name, map_latitude, map_longitude)
      VALUES ($1, 'Fictional public map project', 'Approved project details.', 'published', true,
              'Fictional community', -9.40, 160.20)`, [projectId]);

    const app = express();
    app.use('/api', localInquiryRouter(express, { pool: { query: (...args) => db.query(...args) } }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/public/impact`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const { items } = await response.json();
    const business = items.find((item) => item.id === `business/${businessId}`);
    const project = items.find((item) => item.id === `project/${projectId}`);
    assert.equal(business?.type, 'business');
    assert.equal(business?.summary, 'Approved fictional business details.');
    assert.equal(business?.approved, true);
    assert.equal(business?.visibility, 'public');
    assert.equal(project?.type, 'project');
    assert.equal(items.some((item) => item.id === `business/${draftBusinessId}`), false);
    assert.equal(items.some((item) => item.summary?.includes('This draft must remain private.')), false);
    console.log('PASS Supabase impact feed: approved project/business details shown; unpublished business text excluded.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.query('ROLLBACK').catch(() => {});
    db.release();
    await pool.end();
    console.log('Supabase map fixtures rolled back; no persistent test rows left.');
  }
}

main().catch((error) => {
  console.error('Supabase impact-feed check failed:', error.code || error.name);
  process.exitCode = 1;
});
