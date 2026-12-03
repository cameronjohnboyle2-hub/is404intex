// Public impact-feed integration against local PostgreSQL. All fixture rows roll back.
require('dotenv').config({ quiet: true });
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createPool } = require('../database/connection');
const { localInquiryRouter } = require('../local-inquiries');

test('impact feed includes approved projects and business profiles, excluding hidden or draft data', { timeout: 30000 }, async (t) => {
  const pool = createPool({ target: 'local', localOnly: true });
  const db = await pool.connect();
  const token = randomUUID();
  let server;
  await db.query('BEGIN');
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    try { await db.query('ROLLBACK'); } finally { db.release(); await pool.end(); }
  });

  const publicProjectId = `impact-project-${token}`;
  const hiddenProjectId = `impact-hidden-project-${token}`;
  const visibleBusinessId = `impact-business-${token}`;
  const draftBusinessId = `impact-draft-business-${token}`;
  await db.query(`INSERT INTO srca_demo.project
    (project_id, project_name, project_summary, project_publication_status,
     map_visible, map_location_name, map_latitude, map_longitude)
    VALUES ($1, 'Fictional public map project', 'Approved project details.', 'published', true,
            'Fictional community', -9.40, 160.20),
           ($2, 'Fictional unpublished project', 'Private project details.', 'draft', true,
            'Fictional community', -9.40, 160.20)`, [publicProjectId, hiddenProjectId]);
  await db.query(`INSERT INTO srca_demo.business
    (map_business_id, map_business_name, map_location_name, map_latitude, map_longitude, map_visible)
    VALUES ($1, 'Fictional public business', 'Fictional district', -9.42, 160.22, true),
           ($2, 'Fictional draft business', 'Fictional district', -9.42, 160.22, true)`,
  [visibleBusinessId, draftBusinessId]);
  await db.query(`INSERT INTO srca_demo.content
    (content_id, content_type, content_title, content_business_id, content_live_text,
     content_publication_state, content_published_at)
    VALUES ($1, 'text', 'Fictional business detail', $2, 'Approved fictional business details.', 'published', now()),
           ($3, 'text', 'Private draft detail', $4, 'This draft must remain private.', 'draft', NULL)`,
  [`impact-content-${token}`, visibleBusinessId, `impact-draft-content-${token}`, draftBusinessId]);

  const app = express();
  app.use('/api', localInquiryRouter(express, { pool: { query: (...args) => db.query(...args) } }));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/public/impact`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { items } = await response.json();
  const project = items.find((item) => item.id === `project/${publicProjectId}`);
  const business = items.find((item) => item.id === `business/${visibleBusinessId}`);
  assert.equal(project?.type, 'project');
  assert.equal(project?.summary, 'Approved project details.');
  assert.equal(business?.type, 'business');
  assert.equal(business?.title, 'Fictional public business');
  assert.equal(business?.summary, 'Approved fictional business details.');
  assert.deepEqual(business?.location, { label: 'Fictional district', latitude: -9.42, longitude: 160.22 });
  assert.equal(business?.approved, true);
  assert.equal(business?.visibility, 'public');
  assert.equal(Object.hasOwn(business || {}, 'imageUrl'), false, 'The feed must not invent a public image URL without an approved storage route.');
  assert.equal(items.some((item) => item.id === `project/${hiddenProjectId}`), false);
  assert.equal(items.some((item) => item.id === `business/${draftBusinessId}`), false);
  assert.equal(items.some((item) => item.summary?.includes('This draft must remain private.')), false);
});
