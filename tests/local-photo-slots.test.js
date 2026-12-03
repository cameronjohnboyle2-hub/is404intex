// Real local PostgreSQL + real HTTP: upload -> private draft -> publish -> public bytes -> withdrawal.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID, createHash } = require('node:crypto');
const sharp = require('sharp');
require('dotenv').config({ quiet: true });
const { createPool } = require('../database/connection');
const { errorHandler } = require('../api-errors');
const { permissionsForRole } = require('../local-permissions');

const jpeg = (width, color) => sharp({ create: { width, height: 80, channels: 3, background: color } }).jpeg().toBuffer();

test('project photos: private until an Admin publishes; withdrawal closes the image URL', { timeout: 60000 }, async () => {
  const pool = createPool(process.env.TEST_TARGET === 'supabase' ? { target: 'supabase' } : { target: 'local', localOnly: true });
  const token = randomUUID().slice(0, 8);
  const projectId = `PHOTO-QA-${token}`;
  const staff = {};
  const photoIds = [];
  let server;
  try {
    for (const role of ['Admin', 'Editor', 'Viewer']) {
      staff[role] = { staff_id: `photo-qa-${token}-${role}`, staff_role: role };
      await pool.query("INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional photo QA',$2,true)", [staff[role].staff_id, role]);
    }
    await pool.query("INSERT INTO srca_demo.project(project_id,project_name,project_publication_status,map_visible) VALUES ($1,'Fictional photo QA project','published',false)", [projectId]);

    const signedIn = (req, res, next) => { req.localStaff = staff[req.headers['x-test-staff']]; return req.localStaff ? next() : res.status(401).json({ error: 'no' }); };
    const needs = (capability) => (req, res, next) => signedIn(req, res, () => permissionsForRole(req.localStaff.staff_role)[capability] ? next() : res.status(403).json({ error: 'no' }));
    const app = express();
    const photos = require('../local-photos');
    app.use('/api', photos(express, pool, signedIn, () => true, { read: needs('content.read'), edit: needs('content.edit'), publish: needs('content.publish'), review: needs('media.review') }));
    app.use(errorHandler);
    server = app.listen(0);
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const slot = `${base}/staff/photo-slots/project/${projectId}`;
    const publicImage = `${base}/public/photos/project/${projectId}/image`;
    const send = (role, path, options = {}) => fetch(path, { ...options, headers: { 'x-test-staff': role, ...(options.json ? { 'Content-Type': 'application/json' } : {}) }, body: options.json ? JSON.stringify(options.json) : options.body });
    const upload = (role, buffer, fields = {}) => {
      const data = new FormData();
      const all = { alt: 'Children at a fictional school', permissionConfirmed: 'true', people: '[]', expectedPhotoId: '', ...fields };
      for (const [k, v] of Object.entries(all)) data.append(k, v);
      data.append('image', new Blob([buffer], { type: 'image/jpeg' }), 'x.jpg');
      return send(role, slot, { method: 'POST', body: data });
    };

    // Empty slot, then upload as an Editor: saved privately, not public.
    assert.equal((await (await send('Editor', slot)).json()).photo, null);
    const first = await upload('Editor', await jpeg(400, '#46a'));
    assert.equal(first.status, 201);
    const firstId = (await first.json()).photo.id; photoIds.push(firstId);
    assert.equal((await fetch(publicImage)).status, 404, 'upload alone never publishes');
    const stored = await pool.query('SELECT image_bytes, sha256 FROM srca_demo.photo_image WHERE photo_id=$1', [firstId]);
    assert.equal(createHash('sha256').update(stored.rows[0].image_bytes).digest('hex'), stored.rows[0].sha256);
    assert.equal((await send('Editor', `${base}/staff/photos/${firstId}/image`)).status, 200, 'staff can preview the draft');

    // Invalid uploads are refused and leave nothing behind.
    assert.equal((await upload('Editor', Buffer.from('not an image'))).status, 400);
    assert.equal((await upload('Editor', await jpeg(300, '#111'), { alt: ' ' })).status, 400);
    assert.equal((await upload('Editor', await jpeg(300, '#111'), { permissionConfirmed: 'false' })).status, 400);
    assert.equal((await upload('Editor', await jpeg(300, '#111'), { people: JSON.stringify([{ reference: 'P1', isChild: true }]) })).status, 400, 'child needs a guardian reference');
    assert.equal((await upload('Viewer', await jpeg(300, '#111'))).status, 403);
    assert.equal((await upload('Editor', await jpeg(300, '#111'))).status, 409, 'must name the photo being replaced');

    // Only an Admin publishes. Editor and Viewer cannot.
    const publish = (role, id) => send(role, `${slot}/publish`, { method: 'POST', json: { expectedPhotoId: id } });
    assert.equal((await publish('Editor', firstId)).status, 403);
    assert.equal((await publish('Viewer', firstId)).status, 403);
    assert.equal((await publish('Admin', 'wrong-id')).status, 409);
    assert.equal((await publish('Admin', firstId)).status, 204);
    const open = await fetch(publicImage);
    assert.equal(open.status, 200);
    assert.match(open.headers.get('cache-control'), /no-store/);
    assert.equal(createHash('sha256').update(Buffer.from(await open.arrayBuffer())).digest('hex'), stored.rows[0].sha256);

    // Missing/withdrawn consent closes the public URL immediately.
    await pool.query("INSERT INTO srca_demo.consent(consent_id,photo_id,subject_ref,guardian_required,recorded_by_staff_id,decision,recorded_at,method) VALUES ($1,$2,'QA-person',false,$3,'granted',now(),'test')", [`c-${token}`, firstId, staff.Admin.staff_id]);
    assert.equal((await fetch(publicImage)).status, 200);
    await pool.query("UPDATE srca_demo.consent SET withdrawn_at=now() WHERE consent_id=$1", [`c-${token}`]);
    assert.equal((await fetch(publicImage)).status, 404, 'withdrawn permission closes the image');
    await pool.query("DELETE FROM srca_demo.consent WHERE consent_id=$1", [`c-${token}`]);
    assert.equal((await fetch(publicImage)).status, 200);

    // The public feed includes it; Admin withdrawal removes it from both.
    const feedApp = express();
    feedApp.use('/api', require('../local-public-content')(express, pool, async () => null));
    const feedServer = feedApp.listen(0); await once(feedServer, 'listening');
    const feed = () => fetch(`http://127.0.0.1:${feedServer.address().port}/api/public-content`).then(r => r.json());
    try {
      await pool.query("UPDATE srca_demo.project SET map_visible=true, pillar_code=(SELECT pillar_code FROM srca_demo.pillar LIMIT 1) WHERE project_id=$1", [projectId]);
      const listed = JSON.stringify(await feed());
      assert.ok(listed.includes(projectId), 'the fictional project is in the public feed');
      assert.ok(listed.includes(`/api/public/photos/project/${projectId}/image`), 'the feed lists the approved photo');
      assert.equal((await send('Viewer', `${slot}/withdraw`, { method: 'POST', json: { expectedPhotoId: firstId } })).status, 403);
      assert.equal((await send('Editor', `${slot}/withdraw`, { method: 'POST', json: { expectedPhotoId: firstId } })).status, 204);
      assert.equal((await fetch(publicImage)).status, 404, 'withdrawn photo URL is closed');
      assert.equal(JSON.stringify(await feed()).includes('/public/photos/project/' + projectId), false);
    } finally { await new Promise(resolve => feedServer.close(resolve)); }

    // Replacing: the old photo stays private (withdrawn); the new one is a draft until published.
    const second = await upload('Admin', await jpeg(500, '#a64'), { expectedPhotoId: firstId });
    assert.equal(second.status, 201);
    const secondId = (await second.json()).photo.id; photoIds.push(secondId);
    assert.equal((await fetch(publicImage)).status, 404);
    assert.equal((await publish('Admin', secondId)).status, 204);
    assert.equal((await fetch(publicImage)).status, 200);
    const old = await pool.query('SELECT photo_publication_status FROM srca_demo.photo WHERE photo_id=$1', [firstId]);
    assert.equal(old.rows[0].photo_publication_status, 'withdrawn');

    // Download: Admin only, and audited.
    assert.equal((await send('Editor', `${base}/staff/photos/${secondId}/image?download=1`)).status, 403);
    const download = await send('Admin', `${base}/staff/photos/${secondId}/image?download=1`);
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /attachment/);

    // Remove unlinks the photo and closes the URL; the bytes stay for the record.
    assert.equal((await send('Admin', slot, { method: 'DELETE', json: { expectedPhotoId: secondId } })).status, 204);
    assert.equal((await fetch(publicImage)).status, 404);
    assert.equal((await send('Admin', slot)).status, 200);
    assert.equal((await pool.query('SELECT count(*)::int n FROM srca_demo.photo_image WHERE photo_id=$1', [secondId])).rows[0].n, 1);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM srca_demo.content WHERE content_project_id=$1', [projectId]);
    await pool.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id LIKE $1', [`photo-qa-${token}-%`]);
    if (photoIds.length) {
      await pool.query('DELETE FROM srca_demo.consent WHERE photo_id = ANY($1)', [photoIds]);
      await pool.query('DELETE FROM srca_demo.photo WHERE photo_id = ANY($1)', [photoIds]);
    }
    await pool.query('DELETE FROM srca_demo.project WHERE project_id=$1', [projectId]);
    await pool.query('DELETE FROM srca_demo.staff WHERE staff_id LIKE $1', [`photo-qa-${token}-%`]);
    await pool.end();
  }
});
