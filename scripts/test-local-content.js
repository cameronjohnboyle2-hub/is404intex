// API/database verification uses Node.js to check draft, publication and withdrawal behavior using isolated database fixtures. Fixtures are test evidence, not proof of deployed services.
// Local PostgreSQL integration checks. Every write is rolled back, including audits.
const assert = require('node:assert/strict');
const express = require('express');
const { Client } = require('pg');
require('dotenv').config({ quiet: true });

async function main() {
  const url = process.env.LOCAL_DATABASE_URL;
  if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) throw new Error('A local LOCAL_DATABASE_URL is required.');
  const db = new Client({ connectionString: url });
  await db.connect();
  let server;
  try {
    await db.query('BEGIN');
    // Routers retain their real transaction behavior inside a rollback-only outer transaction.
    const connection = {
      query(sql, values) {
        if (sql === 'BEGIN') return db.query('SAVEPOINT content_test_request');
        if (sql === 'COMMIT') return db.query('RELEASE SAVEPOINT content_test_request');
        if (sql === 'ROLLBACK') return db.query('ROLLBACK TO SAVEPOINT content_test_request');
        return db.query(sql, values);
      },
      release() {},
    };
    const pool = { query: db.query.bind(db), connect: async () => connection };
    const staff = await db.query("SELECT staff_id FROM srca_demo.staff WHERE staff_access_active=true ORDER BY staff_id LIMIT 1");
    assert.ok(staff.rowCount, 'An existing active fictional staff fixture is required');
    const auth = (req, res, next) => {
      if (req.headers['x-local-test-auth'] !== 'yes') return res.sendStatus(401);
      req.localStaff = { staff_id: staff.rows[0].staff_id, staff_role: 'Admin' }; next();
    };
    const app = express();
    const origin = (req, value) => value === `http://${req.headers.host}`;
    const edit = (req, res, next) => req.headers['x-local-test-read-only'] ? res.sendStatus(403) : next();
    const publish = (req, res, next) => req.headers['x-local-test-editor'] ? res.sendStatus(403) : edit(req, res, next);
    app.use('/api', require('../local-content')(express, pool, auth, origin, { read: auth, edit, publish }));
    app.use('/api', require('../local-media')(express, pool, auth, origin));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(path, method = 'GET', body, options = {}) {
      return fetch(base + '/api' + path, { method, headers: {
        'Content-Type': 'application/json', 'x-local-test-auth': 'yes', Origin: base, ...options,
      }, body: body === undefined ? undefined : JSON.stringify(body) });
    }
    assert.equal((await request('/staff/content', 'GET', undefined, {'x-local-test-auth': ''})).status, 401);
    const list = await (await request('/staff/content')).json();
    const fixture = list.items.find(x => x.id === 'LOCAL-MISSION');
    assert.ok(fixture, 'Existing LOCAL-MISSION fixture is required');
    const publicBefore = await (await request('/public/home-content')).json();
    const patch = (body, headers) => request('/staff/content/LOCAL-MISSION', 'PATCH', body, headers);
    assert.equal((await patch({ action: 'save', body: '   ' })).status, 400);
    assert.equal((await patch({ action: 'save', body: 'untrusted' }, { Origin: 'http://untrusted.invalid' })).status, 403);
    assert.equal((await patch({ action: 'save', body: 'Rollback-only integration draft.' })).status, 204);
    assert.deepEqual(await (await request('/public/home-content')).json(), publicBefore, 'Draft must stay private');
    assert.equal((await patch({ action: 'publish', expectedDraftSavedAt: 'invalid' })).status, 400);
    assert.equal((await patch({ action: 'publish', expectedDraftSavedAt: '2000-01-01T00:00:00Z' })).status, 409);
    const saved = (await (await request('/staff/content')).json()).items.find(x => x.id === fixture.id);
    assert.equal((await patch({ action: 'publish', expectedDraftSavedAt: saved.draftSavedAt })).status, 204);
    assert.equal((await (await request('/public/home-content')).json()).slots.mission, 'Rollback-only integration draft.');
    assert.equal((await patch({ action: 'withdraw' })).status, 204);
    assert.equal((await (await request('/public/home-content')).json()).slots.mission, undefined);
    const currentItem = async () => (await (await request('/staff/content')).json()).items.find(x => x.id === fixture.id);
    let fullItem = await currentItem();
    assert.equal((await patch({ ...fullItem, title: 'Unsafe draft title' })).status, 400);
    assert.equal((await patch({ ...fullItem, type: 'Story' })).status, 400);
    assert.equal((await patch({ ...fullItem, status: 'draft', body: 'Full record private draft.' }, { 'x-local-test-read-only': 'yes' })).status, 403);
    assert.equal((await patch({ ...fullItem, status: 'draft', body: 'Full record private draft.' }, { 'x-local-test-editor': 'yes' })).status, 204);
    assert.equal((await (await request('/public/home-content')).json()).slots.mission, undefined);
    assert.equal((await patch({ ...fullItem, status: 'published', publishedAt: new Date().toISOString() })).status, 409, 'Stale full records cannot publish');
    fullItem = await currentItem();
    const fullPublish = { ...fullItem, status: 'published', body: 'Full record published body.', publishedAt: new Date().toISOString() };
    assert.equal((await patch(fullPublish, { 'x-local-test-editor': 'yes' })).status, 403, 'Edit permission does not grant publishing');
    assert.equal((await patch(fullPublish)).status, 204);
    assert.equal((await (await request('/public/home-content')).json()).slots.mission, 'Full record published body.');
    fullItem = await currentItem();
    assert.equal((await patch({ ...fullItem, body: 'Changed draft of a published item.' }, { 'x-local-test-editor': 'yes' })).status, 204, 'Saving a published full record is a draft save');
    assert.equal((await (await request('/public/home-content')).json()).slots.mission, 'Full record published body.');
    fullItem = await currentItem();
    assert.equal((await patch({ ...fullItem, status: 'withdrawn' })).status, 204);
    assert.equal((await (await request('/public/home-content')).json()).slots.mission, undefined);
    assert.equal((await request('/staff/media/constructor/publish', 'POST', {})).status, 404);
    const media = await (await request('/staff/media')).json();
    assert.equal(media.items.length, 2, 'Existing local media fixtures required');
    // Publishing parent text, then withdrawing it, must remove both linked media records.
    const parent = (await (await request('/staff/content')).json()).items.find(x => x.id === 'LOCAL-HOME-TEXT');
    assert.ok(parent);
    const parentPatch = body => request('/staff/content/LOCAL-HOME-TEXT', 'PATCH', body);
    assert.equal((await parentPatch({ action: 'save', body: 'Rollback-only media parent.' })).status, 204);
    const parentSaved = (await (await request('/staff/content')).json()).items.find(x => x.id === parent.id);
    assert.equal((await parentPatch({ action: 'publish', expectedDraftSavedAt: parentSaved.draftSavedAt })).status, 204);
    await db.query("DELETE FROM srca_demo.local_media_review WHERE media_id IN ('LOCAL-STORY-001','LOCAL-PHOTO-001')");
    for (const item of media.items) {
      if (!item.validConsent) continue;
      assert.equal((await request(`/staff/media/${item.kind}/publish`, 'POST', {})).status, 409, 'Unreviewed consent cannot publish');
      assert.equal((await request(`/staff/media/${item.kind}/review`, 'POST', { confirmed: true })).status, 204);
      assert.equal((await request(`/staff/media/${item.kind}/publish`, 'POST', {})).status, 204);
    }
    await db.query('SAVEPOINT invalid_consent');
    await db.query("UPDATE srca_demo.consent SET withdrawn_at=now() WHERE story_id='LOCAL-STORY-001' OR photo_id='LOCAL-PHOTO-001'");
    assert.deepEqual(await (await request('/public/local-media')).json(), { story: null, photo: null });
    assert.equal((await request('/public/local-photo')).status, 404);
    assert.equal((await request('/staff/media/story/review', 'POST', { confirmed: true })).status, 409);
    assert.equal((await request('/staff/media/story/publish', 'POST', {})).status, 409);
    await db.query('ROLLBACK TO SAVEPOINT invalid_consent');
    assert.equal((await parentPatch({ action: 'withdraw' })).status, 204);
    const withdrawn = await (await request('/public/local-media')).json();
    assert.deepEqual(withdrawn, { story: null, photo: null });
    assert.equal((await request('/public/local-photo')).status, 404);
    assert.equal((await request('/staff/media/story/publish', 'POST', {})).status, 409);
    const audits = await db.query("SELECT count(*)::int n FROM srca_demo.audit_log WHERE details IS NULL AND entity_id='LOCAL-MISSION' AND action IN ('content_save','content_publish','content_withdraw')");
    assert.ok(audits.rows[0].n >= 3);
    console.log('PASS: content draft isolation, validation, publish conflict, publication, withdrawal, media gates, origin and auth middleware; all writes rolled back.');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await db.query('ROLLBACK');
    await db.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
