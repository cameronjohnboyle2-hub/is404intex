// Real local PostgreSQL + HTTP: map entries stay private until explicitly shown, and the public feed follows.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
require('dotenv').config({ quiet: true });
const { createPool } = require('../database/connection');
const { errorHandler } = require('../api-errors');
const { permissionsForRole } = require('../local-permissions');

test('map administration: validation, explicit visibility, generalized coordinates, public feed', { timeout: 60000 }, async () => {
  const pool = createPool(process.env.TEST_TARGET === 'supabase' ? { target: 'supabase' } : { target: 'local', localOnly: true });
  const token = randomUUID().slice(0, 8);
  const businessId = `MAP-QA-B-${token}`;
  const projectId = `MAP-QA-P-${token}`;
  const staff = {};
  let server;
  try {
    for (const role of ['Admin', 'Editor', 'Viewer']) {
      staff[role] = { staff_id: `map-qa-${token}-${role}`, staff_role: role };
      await pool.query("INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional map QA',$2,true)", [staff[role].staff_id, role]);
    }
    await pool.query("INSERT INTO srca_demo.business(map_business_id,map_business_name) VALUES ($1,'Fictional QA business')", [businessId]);
    await pool.query("INSERT INTO srca_demo.project(project_id,project_name,project_publication_status,map_visible) VALUES ($1,'Fictional QA project','draft',false)", [projectId]);

    const signedIn = (req, res, next) => { req.localStaff = staff[req.headers['x-test-staff']]; return req.localStaff ? next() : res.status(401).json({ error: 'no' }); };
    const needs = (capability) => (req, res, next) => signedIn(req, res, () => permissionsForRole(req.localStaff.staff_role)[capability] ? next() : res.status(403).json({ error: 'no' }));
    const app = express();
    app.use('/api', require('../local-map-admin')(express, pool, signedIn, () => true, { read: needs('content.read'), publish: needs('content.publish') }));
    app.use(errorHandler);
    server = app.listen(0); await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const patch = (role, kind, id, body) => fetch(`${base}/staff/map-entries/${kind}/${id}`, { method: 'PATCH', headers: { 'x-test-staff': role, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const good = { name: 'Fictional QA business', summary: 'A fictional business that sells fictional baskets.', locationName: 'Malaita Province', latitude: -9.04567, longitude: 161.0123, visible: true };

    // Viewers cannot change anything; validation errors name the field.
    assert.equal((await patch('Viewer', 'business', businessId, good)).status, 403);
    const bad = await patch('Editor', 'business', businessId, { ...good, latitude: 50, summary: '' });
    assert.equal(bad.status, 400);
    const fields = (await bad.json()).fields;
    assert.ok(fields.latitude && fields.summary);
    assert.equal((await patch('Editor', 'business', businessId, { ...good, locationName: '' })).status, 400, 'visible needs a place name');
    assert.equal((await patch('Editor', 'business', 'NO-SUCH-ID', good)).status, 404);
    assert.equal((await patch('Editor', 'cow', businessId, good)).status, 404);

    // Saved hidden first: private, coordinates stay private.
    assert.equal((await patch('Editor', 'business', businessId, { ...good, visible: false })).status, 204);
    const listing = await (await fetch(`${base}/staff/map-entries`, { headers: { 'x-test-staff': 'Viewer' } })).json();
    const row = listing.items.find(item => item.id === businessId);
    assert.equal(row.visible, false);
    assert.equal(row.summary, good.summary);

    // Explicit show: coordinates are rounded to two decimals and the project is published with it.
    assert.equal((await patch('Editor', 'business', businessId, good)).status, 204);
    const stored = (await pool.query('SELECT map_latitude, map_longitude, map_visible FROM srca_demo.business WHERE map_business_id=$1', [businessId])).rows[0];
    assert.equal(Number(stored.map_latitude), -9.05);
    assert.equal(Number(stored.map_longitude), 161.01);
    assert.equal(stored.map_visible, true);
    assert.equal((await patch('Admin', 'project', projectId, { name: 'Fictional QA project', summary: 'A fictional well project.', locationName: 'Guadalcanal', latitude: -9.5, longitude: 160.1, visible: true })).status, 204);
    const project = (await pool.query('SELECT project_publication_status, map_visible FROM srca_demo.project WHERE project_id=$1', [projectId])).rows[0];
    assert.deepEqual(project, { project_publication_status: 'published', map_visible: true });
    assert.equal((await pool.query("SELECT count(*)::int n FROM srca_demo.audit_log WHERE action='map_entry_shown' AND actor_staff_id LIKE $1", [`map-qa-${token}-%`])).rows[0].n, 2);

    // The public feed shows both while visible and drops them as soon as visibility is turned off.
    const publicApp = express();
    publicApp.use('/api', require('../local-inquiries').localInquiryRouter(express, { pool }));
    const publicServer = publicApp.listen(0); await once(publicServer, 'listening');
    try {
      const feed = async () => JSON.stringify(await (await fetch(`http://127.0.0.1:${publicServer.address().port}/api/public/impact`)).json());
      let shown = await feed();
      assert.ok(shown.includes(businessId) && shown.includes(projectId));
      assert.ok(shown.includes('-9.05') && !shown.includes('-9.04567'), 'only generalized coordinates are public');
      assert.equal((await patch('Editor', 'business', businessId, { ...good, visible: false })).status, 204);
      assert.equal((await patch('Editor', 'project', projectId, { name: 'Fictional QA project', summary: 'A fictional well project.', locationName: 'Guadalcanal', latitude: -9.5, longitude: 160.1, visible: false })).status, 204);
      shown = await feed();
      assert.ok(!shown.includes(businessId) && !shown.includes(projectId), 'hidden entries leave the public map');
    } finally { await new Promise(resolve => publicServer.close(resolve)); }
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM srca_demo.content WHERE content_business_id=$1', [businessId]);
    await pool.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id LIKE $1', [`map-qa-${token}-%`]);
    await pool.query('DELETE FROM srca_demo.business WHERE map_business_id=$1', [businessId]);
    await pool.query('DELETE FROM srca_demo.project WHERE project_id=$1', [projectId]);
    await pool.query('DELETE FROM srca_demo.staff WHERE staff_id LIKE $1', [`map-qa-${token}-%`]);
    await pool.end();
  }
});
