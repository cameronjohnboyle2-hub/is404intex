// Real local PostgreSQL + real HTTP. Creates run-owned fictional rows and removes only those rows.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID, createHash } = require('node:crypto');
const sharp = require('sharp');
require('dotenv').config({ quiet: true });
const { createPool } = require('../database/connection');
const { errorHandler } = require('../api-errors');

const photo = (width, height, color) => sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();
const form = (buffer, fields = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  data.append('image', new Blob([buffer], { type: 'image/jpeg' }), 'whatever-name.jpg');
  return data;
};

test('private evidence photos: bytes persist, are idempotent, bounded and visible only to the right staff', { timeout: 60000 }, async () => {
  const pool = createPool(process.env.TEST_TARGET === 'supabase' ? { target: 'supabase' } : { target: 'local', localOnly: true });
  const token = randomUUID().slice(0, 8);
  const staff = {};
  const entryIds = [];
  let server;
  try {
    for (const role of ['Admin', 'Editor', 'Viewer']) {
      const id = `evidence-qa-${token}-${role}`;
      staff[role] = { staff_id: id, staff_role: role };
      await pool.query("INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional evidence QA',$2,true)", [id, role]);
    }
    const otherEditor = { staff_id: `evidence-qa-${token}-Other`, staff_role: 'Editor' };
    await pool.query("INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional evidence QA',$2,true)", [otherEditor.staff_id, 'Editor']);
    staff.Other = otherEditor;

    const newEntry = async (staffId) => {
      const { rows } = await pool.query(`INSERT INTO srca_demo.field_entry
        (offline_entry_uuid, project_id, entered_by_staff_id, entry_type, activity_on, captured_at, last_edited_at, server_version, field_received_at, field_review_status)
        VALUES ($1,$3,$2,'school_fee',current_date,now(),now(),1,now(),'pending') RETURNING field_entry_id`, [randomUUID(), staffId, process.env.TEST_TARGET === 'supabase' ? 'P1' : 'LOCAL-MAP-DEMO-001']);
      entryIds.push(rows[0].field_entry_id);
      return String(rows[0].field_entry_id);
    };
    const editorEntry = await newEntry(staff.Editor.staff_id);

    // Fake sign-in: the header names the test staff member. Real servers use session cookies.
    const asStaff = (req, res, next) => { req.localStaff = staff[req.headers['x-test-staff']]; return req.localStaff ? next() : res.status(401).json({ error: 'no' }); };
    const mayCreate = (req, res, next) => asStaff(req, res, () => req.localStaff.staff_role === 'Viewer' ? res.status(403).json({ error: 'no' }) : next());
    const app = express();
    app.use('/api', require('../local-evidence')(express, pool, asStaff, () => true, { submit: mayCreate }));
    app.use(errorHandler);
    server = app.listen(0);
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const upload = (entryId, role, buffer, fields) => fetch(`${base}/staff/field-entries/${entryId}/evidence`, { method: 'POST', headers: { 'x-test-staff': role }, body: form(buffer, fields) });

    // 1. Round trip: bytes in the database match what the server reports and returns.
    const big = await photo(3000, 2000, '#3a7');
    const attachmentId = 'attach-' + token + '-one';
    const first = await upload(editorEntry, 'Editor', big, { clientAttachmentId: attachmentId, evidenceType: 'receipt' });
    assert.equal(first.status, 201);
    const created = (await first.json()).item;
    const stored = await pool.query('SELECT image_bytes, byte_size, sha256, width_px FROM srca_demo.evidence_image WHERE evidence_id = $1', [created.id]);
    assert.ok(stored.rows[0].width_px <= 1600, 'stored copy is resized');
    assert.equal(createHash('sha256').update(stored.rows[0].image_bytes).digest('hex'), created.sha256);
    const download = await fetch(`${base}/staff/evidence/${created.id}/image`, { headers: { 'x-test-staff': 'Editor' } });
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'image/webp');
    assert.match(download.headers.get('cache-control'), /no-store/);
    assert.equal(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'), created.sha256);

    // 2. Retry with the same attachment id: one attachment only.
    const retry = await upload(editorEntry, 'Editor', big, { clientAttachmentId: attachmentId });
    assert.equal(retry.status, 200);
    assert.equal((await retry.json()).item.id, created.id);
    const count = await pool.query('SELECT count(*)::int n FROM srca_demo.evidence WHERE field_entry_id = $1', [editorEntry]);
    assert.equal(count.rows[0].n, 1);

    // 3. Listing never contains bytes; Admin may read, the uploader may read, another Editor may not.
    const listing = await fetch(`${base}/staff/field-entries/${editorEntry}/evidence`, { headers: { 'x-test-staff': 'Admin' } });
    const listed = await listing.json();
    assert.equal(listed.items.length, 1);
    assert.equal(JSON.stringify(listed).includes('image_bytes'), false);
    assert.equal((await fetch(`${base}/staff/evidence/${created.id}/image`, { headers: { 'x-test-staff': 'Admin' } })).status, 200);
    assert.equal((await fetch(`${base}/staff/evidence/${created.id}/image`, { headers: { 'x-test-staff': 'Other' } })).status, 404);
    assert.equal((await fetch(`${base}/staff/evidence/${created.id}/image`, { headers: { 'x-test-staff': 'Viewer' } })).status, 404);
    assert.equal((await fetch(`${base}/staff/evidence/${created.id}/image`)).status, 401);

    // 3b. Only Admins can download (and each download is audited); the listing shows recorded permissions.
    assert.equal(listed.canDownload, true);
    const asEditorList = await (await fetch(`${base}/staff/field-entries/${editorEntry}/evidence`, { headers: { 'x-test-staff': 'Editor' } })).json();
    assert.equal(asEditorList.canDownload, false);
    const adminDownload = await fetch(`${base}/staff/evidence/${created.id}/image?download=1`, { headers: { 'x-test-staff': 'Admin' } });
    assert.equal(adminDownload.status, 200);
    assert.match(adminDownload.headers.get('content-disposition'), /attachment; filename="srca-photo-\d+\.webp"/);
    assert.equal((await fetch(`${base}/staff/evidence/${created.id}/image?download=1`, { headers: { 'x-test-staff': 'Editor' } })).status, 403);
    const audited = await pool.query("SELECT count(*)::int n FROM srca_demo.audit_log WHERE action='evidence_downloaded' AND actor_staff_id=$1", [staff.Admin.staff_id]);
    assert.equal(audited.rows[0].n, 1);

    // 4. Permissions and bad input leave nothing behind.
    assert.equal((await upload(editorEntry, 'Viewer', big, { clientAttachmentId: 'attach-' + token + '-v1' })).status, 403);
    assert.equal((await upload(editorEntry, 'Other', big, { clientAttachmentId: 'attach-' + token + '-o1' })).status, 404);
    assert.equal((await upload(editorEntry, 'Editor', Buffer.from('this is not an image'), { clientAttachmentId: 'attach-' + token + '-bad' })).status, 400);
    assert.equal((await upload(editorEntry, 'Editor', Buffer.alloc(7 * 1024 * 1024, 1), { clientAttachmentId: 'attach-' + token + '-huge' })).status, 413);
    assert.equal((await upload(editorEntry, 'Editor', big, { clientAttachmentId: 'x' })).status, 400);
    assert.equal((await upload(editorEntry, 'Editor', big, { clientAttachmentId: 'attach-' + token + '-type', evidenceType: 'selfie' })).status, 400);
    const after = await pool.query('SELECT count(*)::int n FROM srca_demo.evidence WHERE field_entry_id = $1', [editorEntry]);
    assert.equal(after.rows[0].n, 1, 'rejected uploads create no rows');

    // 5. Same attachment id cannot be reused on a different entry.
    const secondEntry = await newEntry(staff.Editor.staff_id);
    assert.equal((await upload(secondEntry, 'Editor', big, { clientAttachmentId: attachmentId })).status, 409);

    // 6. Limit of five photos per entry.
    for (let n = 2; n <= 5; n += 1) assert.equal((await upload(editorEntry, 'Editor', await photo(100 + n, 100, '#555'), { clientAttachmentId: `attach-${token}-n${n}` })).status, 201);
    assert.equal((await upload(editorEntry, 'Editor', big, { clientAttachmentId: 'attach-' + token + '-six' })).status, 409);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    const ids = entryIds.length ? entryIds : [0];
    await pool.query('DELETE FROM srca_demo.evidence WHERE field_entry_id = ANY($1)', [ids]);
    await pool.query("DELETE FROM srca_demo.audit_log WHERE actor_staff_id LIKE $1", [`evidence-qa-${token}-%`]);
    await pool.query('DELETE FROM srca_demo.field_entry WHERE field_entry_id = ANY($1)', [ids]);
    await pool.query('DELETE FROM srca_demo.staff WHERE staff_id LIKE $1', [`evidence-qa-${token}-%`]);
    await pool.end();
  }
});
