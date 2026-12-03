// Admin permanent deletion: two confirmations, server rules, atomic cleanup, shared data kept, retries, audit.
// Everything runs inside one database transaction that is rolled back, so no data is left behind.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createPool } = require('../database/connection');
const { randomUUID } = require('node:crypto');
require('dotenv').config({ quiet: true });

const BYTES = Buffer.from('fictional-image-bytes');

test('permanent deletion of reports, stories and inquiries', async () => {
  // Local PostgreSQL by default; TEST_TARGET=supabase runs the same fictional fixtures in the shared test database.
  const remote = process.env.TEST_TARGET === 'supabase';
  const source = createPool(remote ? { target: 'supabase' } : { target: 'local', localOnly: true });
  const db = await source.connect();
  await db.query('BEGIN');
  let failAudit = false; // proves a failed audit write undoes the whole deletion
  const pool = {
    query: (...args) => db.query(...args),
    connect: async () => ({
      query: (sql, args) => failAudit && /INSERT INTO srca_demo\.audit_log/.test(sql)
        ? Promise.reject(Object.assign(new Error('audit down'), { code: '57P01' }))
        : db.query(({ BEGIN: 'SAVEPOINT route', COMMIT: 'RELEASE SAVEPOINT route', ROLLBACK: 'ROLLBACK TO SAVEPOINT route' })[sql] || sql, args),
      release() {},
    }),
  };
  let server;
  try {
    // Staff created inside this rolled-back transaction, so they are never left behind (also works on Supabase).
    const mkStaff = async (name, role) => (await db.query('INSERT INTO srca_demo.staff (staff_first_name, staff_role, staff_access_active) VALUES ($1,$2,true) RETURNING staff_id, staff_role', [name, role])).rows[0];
    const admin = await mkStaff('QA-Admin1', 'Admin');
    const editor = await mkStaff('QA-Editor', 'Editor');
    const otherAdmin = await mkStaff('QA-Admin2', 'Admin');
    const actors = { admin, editor, otherAdmin };
    // x-session simulates the signed-in browser session; the same staff member can have two sessions.
    const gate = (req, res, next) => {
      const actor = actors[req.headers['x-actor']];
      if (!actor) return res.status(401).json({ error: 'Unauthorized' });
      req.localStaff = actor; req.sessionKey = req.headers['x-session'] || 'session-a'; next();
    };
    const sameOrigin = (req, origin) => origin === `http://${req.headers.host}`;
    const app = express();
    app.use('/api', require('../local-field')(express, pool, gate, sameOrigin));
    app.use('/api', require('../local-deletion')(express, pool, gate, sameOrigin));
    app.use('/api', require('../local-inquiries').localInquiryRouter(express, { pool }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, method = 'GET', body, actor = 'admin', extra = {}) => {
      const response = await fetch(base + '/api' + path, { method, headers: { Origin: base, 'Content-Type': 'application/json', 'x-actor': actor, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
    const prepare = (kind, id, actor = 'admin', extra = {}) => call(`/staff/permanent-deletions/${kind}/${id}/prepare`, 'POST', { confirmed: true }, actor, extra);
    const remove = (kind, id, token, confirmation = 'DELETE', actor = 'admin', extra = {}) => call(`/staff/permanent-deletions/${kind}/${id}`, 'DELETE', { token, confirmation }, actor, extra);
    const count = async (sql, args = []) => (await db.query(sql, args)).rows[0].n;
    const exists = (table, col, id) => count(`SELECT count(*)::int n FROM srca_demo.${table} WHERE ${col}=$1`, [id]);
    const token = randomUUID().slice(0, 8);

    // ---- fixtures: two reports sharing one story; a private photo; a public photo slot; a story with a photo
    const mkReport = async (title) => {
      const body = { ...(remote ? { projectId: 'P1' } : {}), clientId: randomUUID(), type: 'wash_station', title, community: 'Fictional place', site: 'Fictional station', visitDate: '2026-12-03',
        participantReference: 'QA-REF', notes: 'private note', amount: null, involvesChild: false,
        consent: { participant: true, guardian: false, publicShare: true, method: 'verbal', subjectRef: 'QA-REF' }, peopleInMedia: [], privateEvidence: [] };
      const created = await call('/staff/field-entries', 'POST', body, 'editor');
      assert.equal(created.status, 201, JSON.stringify(created.body));
      return { id: created.body.item.id, body };
    };
    const A = await mkReport('QA delete A');
    const B = await mkReport('QA delete B');
    const C = await mkReport('QA keep C');
    const evidenceId = (await db.query("INSERT INTO srca_demo.evidence (field_entry_id, evidence_number, evidence_type) VALUES ($1,1,'site_photo') RETURNING evidence_id", [A.id])).rows[0].evidence_id;
    await db.query("INSERT INTO srca_demo.evidence_image (evidence_id, client_attachment_id, image_bytes, mime_type, byte_size, sha256, width_px, height_px) VALUES ($1,$2,$3,'image/webp',$4,repeat('a',64),1,1)", [evidenceId, `qa-${token}`, BYTES, BYTES.length]);
    const mkStory = async (id) => { await db.query('INSERT INTO srca_demo.story (story_id, story_title) VALUES ($1,$2)', [id, 'QA story ' + id]); };
    const ownedStory = `qa-own-${token}`; const sharedStory = `qa-shared-${token}`;
    await mkStory(ownedStory); await mkStory(sharedStory);
    await db.query('INSERT INTO srca_demo.field_story_link (field_entry_id, story_id) VALUES ($1,$2),($3,$4)', [A.id, ownedStory, B.id, sharedStory]);
    // sharedStory is linked to B only; also link it to A so A deletion must keep it.
    await db.query('INSERT INTO srca_demo.field_story_link (field_entry_id, story_id) VALUES ($1,$2)', [A.id, sharedStory]);
    // photo slot owned by ownedStory, with image bytes
    const mkPhoto = async (photoId) => {
      await db.query('INSERT INTO srca_demo.photo (photo_id) VALUES ($1)', [photoId]);
      await db.query("INSERT INTO srca_demo.photo_image (photo_id, image_bytes, mime_type, byte_size, sha256, width_px, height_px) VALUES ($1,$2,'image/webp',$3,repeat('a',64),1,1)", [photoId, BYTES, BYTES.length]);
    };
    const ownedPhoto = `qa-ph-own-${token}`; const sharedPhoto = `qa-ph-shared-${token}`;
    await mkPhoto(ownedPhoto); await mkPhoto(sharedPhoto);
    await db.query("INSERT INTO srca_demo.content (content_id, content_story_id, content_photo_id) VALUES ($1,$2,$3)", [`photo-story-${ownedStory}-1`, ownedStory, ownedPhoto]);
    await db.query("INSERT INTO srca_demo.content (content_id, content_story_id, content_photo_id) VALUES ($1,$2,$3)", [`photo-story-${sharedStory}-1`, sharedStory, sharedPhoto]);
    await db.query("INSERT INTO srca_demo.content (content_id, content_photo_id) VALUES ($1,$2)", [`qa-homepage-${token}`, sharedPhoto]); // another page uses sharedPhoto
    await db.query("INSERT INTO srca_demo.consent (consent_id, story_id, purpose, decision, recorded_at, method, guardian_required) VALUES ($1,$2,'publish_story','granted',now(),'test',false)", [`qa-c-${token}`, ownedStory]);

    // ---- 1. Authorization and request rules
    assert.equal((await prepare('field', A.id, 'editor')).status, 403, 'Editor cannot prepare');
    assert.equal((await call(`/staff/permanent-deletions/field/${A.id}/prepare`, 'POST', { confirmed: true }, 'nobody')).status, 401);
    assert.equal((await call(`/staff/permanent-deletions/field/${A.id}/prepare`, 'POST', {}, 'admin')).status, 400, 'first confirmation required');
    const wrongOrigin = await fetch(`${base}/api/staff/permanent-deletions/field/${A.id}/prepare`, { method: 'POST', headers: { Origin: 'http://evil.example', 'Content-Type': 'application/json', 'x-actor': 'admin' }, body: '{"confirmed":true}' });
    assert.equal(wrongOrigin.status, 403);
    assert.equal((await prepare('bogus', A.id)).status, 404);
    assert.equal((await prepare('field', 'abc')).status, 404);
    assert.equal((await prepare('field', '999999999')).status, 404);

    // ---- 2. Preview is read-only and names the record
    const prep = await prepare('field', A.id);
    assert.equal(prep.status, 200);
    assert.equal(prep.body.label.title, 'QA delete A');
    assert.equal(prep.body.label.type, 'Field report');
    assert.ok(prep.body.consequences.some((line) => /KEPT/.test(line)), 'shared story is explained as kept');
    assert.equal(await exists('field_entry', 'field_entry_id', A.id), 1, 'prepare deletes nothing');

    // ---- 3. Token rules (each failure leaves everything intact)
    assert.equal((await remove('field', A.id, prep.body.token, 'delete')).status, 400, 'must type DELETE exactly');
    assert.equal((await remove('field', A.id, prep.body.token, '')).status, 400);
    assert.equal((await remove('field', A.id, 'short')).status, 400);
    assert.equal((await remove('field', A.id, 'x'.repeat(43))).status, 403, 'unknown token');
    assert.equal((await remove('field', B.id, prep.body.token)).status, 403, 'token for another record');
    assert.equal((await remove('field', A.id, prep.body.token, 'DELETE', 'editor')).status, 403, 'Editor cannot delete');
    assert.equal((await remove('field', A.id, prep.body.token, 'DELETE', 'otherAdmin')).status, 403, 'another Admin cannot use my token');
    assert.equal((await remove('field', A.id, prep.body.token, 'DELETE', 'admin', { 'x-session': 'session-b' })).status, 403, 'another sign-in session cannot use it');
    assert.equal(await exists('field_entry', 'field_entry_id', A.id), 1, 'cancel or refusal keeps the report');
    await db.query("UPDATE srca_demo.deletion_confirmation SET expires_at = now() - interval '1 second' WHERE record_id=$1", [A.id]);
    assert.equal((await remove('field', A.id, prep.body.token)).status, 410, 'expired');
    // stale: record changes after confirmation
    const prep2 = await prepare('field', A.id);
    await db.query("INSERT INTO srca_demo.evidence (field_entry_id, evidence_number, evidence_type) VALUES ($1,2,'site_photo')", [A.id]);
    assert.equal((await remove('field', A.id, prep2.body.token)).status, 409, 'record changed after confirmation');
    assert.equal(await exists('field_entry', 'field_entry_id', A.id), 1);

    // ---- 4. Atomic: a failed audit write undoes the whole deletion
    const prep3 = await prepare('field', A.id);
    failAudit = true;
    const failed = await remove('field', A.id, prep3.body.token);
    failAudit = false;
    assert.equal(failed.status >= 500, true);
    assert.equal(await exists('field_entry', 'field_entry_id', A.id), 1, 'nothing deleted when audit fails');
    assert.equal(await exists('evidence', 'evidence_id', evidenceId), 1);
    assert.equal(await count('SELECT count(*)::int n FROM srca_demo.deletion_confirmation WHERE token_hash IS NOT NULL AND used_at IS NOT NULL AND record_id=$1', [A.id]), 0, 'token not burned by a failed attempt');

    // ---- 5. Real deletion of report A, duplicates, shared data
    const prep4 = await prepare('field', A.id);
    // One shared test connection cannot interleave two requests; true concurrency is tested with real pool connections.
    assert.equal((await remove('field', A.id, prep4.body.token)).status, 200);
    assert.ok((await remove('field', A.id, prep4.body.token)).status >= 400, 'a duplicate request is refused');
    assert.equal(await exists('field_entry', 'field_entry_id', A.id), 0);
    assert.equal(await exists('field_entry_detail', 'field_entry_id', A.id), 0);
    assert.equal(await exists('evidence', 'field_entry_id', A.id), 0);
    assert.equal(await exists('evidence_image', 'evidence_id', evidenceId), 0, 'evidence image bytes erased');
    assert.equal(await exists('consent', 'field_entry_id', A.id), 0);
    assert.equal(await exists('story', 'story_id', ownedStory), 0, 'owned story deleted');
    assert.equal(await exists('consent', 'story_id', ownedStory), 0);
    assert.equal(await exists('photo', 'photo_id', ownedPhoto), 0, 'orphan photo deleted');
    assert.equal(await exists('photo_image', 'photo_id', ownedPhoto), 0, 'orphan photo bytes erased');
    assert.equal(await exists('story', 'story_id', sharedStory), 1, 'shared story kept');
    assert.equal(await exists('field_story_link', 'field_entry_id', B.id), 1, 'other report keeps its link');
    assert.equal(await exists('field_story_link', 'field_entry_id', A.id), 0);
    assert.equal(await exists('photo', 'photo_id', sharedPhoto), 1, 'photo in use elsewhere kept');
    assert.equal(await exists('field_entry', 'field_entry_id', C.id), 1, 'unrelated report kept');
    assert.equal((await prepare('field', A.id)).status, 404, 'cannot delete twice');

    // ---- 6. Old offline retry cannot bring it back
    const retry = await call('/staff/field-entries', 'POST', A.body, 'editor');
    assert.equal(retry.status, 410);
    assert.equal(await exists('field_entry_detail', 'client_id', A.body.clientId), 0, 'not re-created');

    // ---- 7. Public totals and feed no longer include a deleted approved report
    await call(`/staff/field-entries/${B.id}`, 'PATCH', { status: 'approved' }, 'admin');
    const before = await count('SELECT count(*)::int n FROM srca_demo.public_field_activity');
    const prepB = await prepare('field', B.id);
    assert.equal((await remove('field', B.id, prepB.body.token)).status, 200);
    assert.equal(await count('SELECT count(*)::int n FROM srca_demo.public_field_activity'), before - 1, 'public count drops');
    assert.equal(await exists('story', 'story_id', sharedStory), 0, 'B was the last report using that story, so it is deleted with B');
    assert.equal(await exists('photo', 'photo_id', sharedPhoto), 1, 'photo still used by another page is kept');
    // A standalone story (not owned by a report) with a photo slot, for the story deletion step.
    const storyX = `qa-x-${token}`;
    await mkStory(storyX);
    await db.query('INSERT INTO srca_demo.content (content_id, content_story_id, content_photo_id) VALUES ($1,$2,$3)', [`photo-story-${storyX}-1`, storyX, sharedPhoto]);

    // ---- 8. Story deletion (a story with a photo slot)
    const prepS = await prepare('story', storyX);
    assert.equal(prepS.status, 200);
    assert.equal((await remove('story', storyX, prepS.body.token, 'nope')).status, 400);
    assert.equal(await exists('story', 'story_id', storyX), 1, 'cancel keeps story');
    assert.equal((await remove('story', storyX, prepS.body.token)).status, 200);
    assert.equal(await exists('story', 'story_id', storyX), 0);
    assert.equal(await exists('content', 'content_id', `qa-homepage-${token}`), 1, 'unrelated content kept');
    assert.equal(await exists('photo', 'photo_id', sharedPhoto), 1, 'photo still used by another page is kept');
    assert.equal(await exists('content', 'content_id', `photo-story-${storyX}-1`), 0, 'story photo slot removed');

    // ---- 9. Inquiry deletion and retry guard
    const requestId = randomUUID();
    const inquiryBody = { contact: { name: 'QA Visitor', email: 'qa@example.org', phone: '' }, organization: '', location: '', message: 'Fictional message', consentToContact: true, supportInterests: ['volunteer'], program: '', givingRange: 'discuss', requestId };
    const submitted = await call('/inquiries', 'POST', inquiryBody, 'admin');
    assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
    const prepI = await prepare('inquiry', requestId);
    assert.equal(prepI.body.label.type, 'Inquiry');
    assert.equal((await remove('inquiry', requestId, prepI.body.token)).status, 200);
    assert.equal(await exists('inquiry', 'inquiry_id', requestId), 0);
    assert.equal((await call('/inquiries', 'POST', inquiryBody, 'admin')).status, 201, 'retry looks successful');
    assert.equal(await exists('inquiry', 'inquiry_id', requestId), 0, 'retry does not re-create it');

    // ---- 10. Audit: who, what, which ID, when; no deleted content; the log itself is not erased
    const events = (await db.query("SELECT action, entity_type, entity_id, actor_staff_id, occurred_at, details FROM srca_demo.audit_log WHERE action='permanent_delete' AND actor_staff_id=$1 ORDER BY occurred_at", [admin.staff_id])).rows;
    assert.equal(events.length, 4, 'report A, report B, story, inquiry');
    assert.ok(events.every((e) => e.actor_staff_id === admin.staff_id && e.occurred_at && e.details === null));
    assert.deepEqual(events.map((e) => e.entity_type), ['field_entry', 'field_entry', 'story', 'inquiry']);
    const dump = JSON.stringify(events);
    for (const secret of ['QA delete', 'private note', 'QA Visitor', 'qa@example.org', 'Fictional message']) assert.ok(!dump.includes(secret));
  } finally {
    server?.close();
    await db.query('ROLLBACK');
    db.release();
    await source.end();
  }
});
