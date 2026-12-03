// Full local HTTP integration test. Creates only uniquely named fictional staff/inquiries.
// Exercises staff lifecycle and inquiry ownership through the authenticated server routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const net = require('node:net');
const { randomUUID, randomBytes } = require('node:crypto');
require('dotenv').config({ quiet: true });
const { createPool } = require('../database/connection');
const { hashPassword } = require('../staff-passwords');

test('Admin staff lifecycle and Editor inquiry ownership are enforced end to end', { timeout: 45000 }, async () => {
  const pool = createPool({ target: 'local', localOnly: true });
  const prefix = `staff-management-qa-${randomUUID()}`;
  const adminId = `${prefix}-admin`;
  const adminEmail = `${prefix}-admin@example.invalid`;
  const password = randomBytes(24).toString('hex');
  let child;
  let origin;
  async function request(route, { method = 'GET', body, cookie, foreign = false } = {}) {
    const response = await fetch(origin + route, { method, headers: {
      Origin: foreign ? 'http://foreign.invalid' : origin,
      ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text(); let json; try { json = JSON.parse(text); } catch {}
    return { status: response.status, text, json, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  async function login(email, value = password) {
    const result = await request('/auth/password', { method: 'POST', body: { email, password: value } });
    assert.equal(result.status, 200, 'staff password login'); return result.cookie;
  }
  const form = (suffix, role = 'Editor') => ({ firstName: 'Fictional', lastName: suffix,
    email: `${prefix}-${suffix}@example.invalid`, role, password, active: true });
  try {
    await pool.query("INSERT INTO srca_demo.staff (staff_id,staff_first_name,staff_email,staff_role,staff_access_active) VALUES ($1,'QA Admin',$2,'Admin',true)", [adminId, adminEmail]);
    const probe = net.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
    const port = probe.address().port; await new Promise(resolve => probe.close(resolve)); origin = `http://127.0.0.1:${port}`;
    const hash = await hashPassword(password); let output = '';
    child = spawn(process.execPath, ['server.js', '--local-http'], { env: { ...process.env,
      NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), DATABASE_TARGET: 'local',
      ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_LOCAL_INQUIRIES: 'true',
      STAFF_PASSWORD_HASHES: JSON.stringify({ [adminEmail]: hash }),
    }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
    for (let i = 0; i < 100 && !output.includes('server listening'); i++) {
      if (child.exitCode !== null) throw new Error('Local test server exited.');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(output.includes('server listening'));
    const admin = await login(adminEmail);
    assert.equal((await request('/api/staff/users')).status, 401);
    assert.equal((await request('/api/staff/users', { method: 'POST', cookie: admin, body: form('foreign'), foreign: true })).status, 403);
    assert.equal((await request('/api/staff/users', { method: 'POST', cookie: admin, body: { ...form('weak'), password: 'short' } })).status, 400);
    assert.equal((await request('/api/staff/users', { method: 'POST', cookie: admin, body: { ...form('invalid'), role: 'Owner' } })).status, 400);

    async function create(suffix, role) {
      const body = form(suffix, role);
      const result = await request('/api/staff/users', { method: 'POST', cookie: admin, body });
      assert.equal(result.status, 201, 'Admin creates staff'); assert.match(result.json.id, /^ST\d+$/);
      return { ...body, id: result.json.id };
    }
    const editor = await create('editor', 'Editor');
    const other = await create('other', 'Editor');
    const viewer = await create('viewer', 'Viewer');
    assert(Number(other.id.slice(2)) > Number(editor.id.slice(2)));
    assert(Number(viewer.id.slice(2)) > Number(other.id.slice(2)));
    const duplicate = await request('/api/staff/users', { method: 'POST', cookie: admin, body: { ...form('duplicate'), email: editor.email.toUpperCase() } });
    assert.equal(duplicate.status, 409); assert(duplicate.json.fields.email);
    const list = await request('/api/staff/users', { cookie: admin });
    assert.equal(list.status, 200); assert(!/password_hash|password_salt/.test(list.text));
    const credentials = (await pool.query('SELECT password_hash,password_salt FROM srca_demo.staff_login_credentials WHERE staff_id=$1', [editor.id])).rows[0];
    assert.equal(credentials.password_hash.length, 128); assert.notEqual(credentials.password_hash, password);
    let editorCookie = await login(editor.email);
    const viewerCookie = await login(viewer.email);
    assert.equal((await request('/auth/me', { cookie: editorCookie })).json.staffId, editor.id);
    for (const cookie of [editorCookie, viewerCookie]) {
      for (const [method, path, body] of [['GET', '', undefined], ['POST', '', form('forbidden')], ['PATCH', '/' + editor.id, editor], ['DELETE', '/' + viewer.id]]) {
        assert.equal((await request('/api/staff/users' + path, { method, cookie, body })).status, 403);
      }
    }
    assert.equal((await request('/api/staff/users/' + adminId, { method: 'DELETE', cookie: admin })).status, 409);
    assert.equal((await request('/api/staff/users/' + adminId, { method: 'PATCH', cookie: admin, body: { ...form('self'), email: adminEmail, role: 'Viewer' } })).status, 409);

    // Role changes invalidate existing sessions and new logins use the new role.
    assert.equal((await request('/api/staff/users/' + editor.id, { method: 'PATCH', cookie: admin, body: { ...editor, password: '', role: 'Viewer' } })).status, 200);
    assert.equal((await request('/auth/me', { cookie: editorCookie })).status, 401);
    const downgraded = await login(editor.email);
    assert.equal((await request('/auth/me', { cookie: downgraded })).json.role, 'Viewer');
    const newPassword = randomBytes(24).toString('hex');
    assert.equal((await request('/api/staff/users/' + editor.id, { method: 'PATCH', cookie: admin, body: { ...editor, password: newPassword } })).status, 200);
    assert.equal((await request('/auth/password', { method: 'POST', body: { email: editor.email, password } })).status, 401);
    editorCookie = await login(editor.email, newPassword);

    async function inquiry(suffix) {
      const result = await request('/api/inquiries', { method: 'POST', body: {
        contact: { name: 'Fictional QA', email: `${prefix}-${suffix}@example.invalid`, phone: '' },
        organization: '', location: '', supportInterests: ['volunteer'], givingRange: '', program: '',
        message: `${prefix}-${suffix}`, consentToContact: true,
      } });
      assert.equal(result.status, 201); return result.json.id;
    }
    const own = await inquiry('owned'); const unrelated = await inquiry('unrelated');
    const assign = (id, staffId, cookie) => request(`/api/staff/inquiries/${id}/assign`, { method: 'POST', cookie, body: { staffId } });
    assert.equal((await assign(own, editor.id, admin)).status, 204);
    assert.equal((await assign(unrelated, other.id, admin)).status, 204);
    assert.equal((await request('/api/staff/assignable-staff', { cookie: editorCookie })).status, 403);
    assert.equal((await request(`/api/staff/inquiries/${own}/notifications`, { cookie: editorCookie })).status, 200);
    assert.equal((await request(`/api/staff/inquiries/${unrelated}/notifications`, { cookie: editorCookie })).status, 403);
    assert.equal((await assign(unrelated, editor.id, editorCookie)).status, 403);
    assert.equal((await request(`/api/staff/inquiries/${unrelated}`, { method: 'PATCH', cookie: editorCookie, body: { status: 'responded' } })).status, 403);
    assert.equal((await request(`/api/staff/inquiries/${own}`, { method: 'PATCH', cookie: editorCookie, body: { status: 'responded' } })).status, 204);
    const csv = await request('/api/staff/inquiries-export', { cookie: editorCookie });
    assert.equal(csv.status, 403, 'Only an Admin may download the CSV');
    assert.equal((await request('/api/staff/inquiries-export', { cookie: viewerCookie })).status, 403);
    assert.equal((await request('/api/staff/inquiries-export', { cookie: admin })).status, 200);
    assert.equal((await assign(own, other.id, editorCookie)).status, 403);
    const visible = await request('/api/staff/inquiries', { cookie: editorCookie });
    assert(visible.json.items.some(item => item.id === own));
    assert(!visible.json.items.some(item => item.id === unrelated));
    const viewerSummary = await request('/api/staff/inquiries', { cookie: viewerCookie });
    assert.equal(viewerSummary.json.items.length, 0); assert(viewerSummary.json.summary.total >= 2);
    assert(!viewerSummary.text.includes(prefix + '-owned'));
    const removal = () => request(`/api/staff/inquiries/${own}/removal-request`, { method: 'POST', cookie: editorCookie, body: { reason: 'Fictional reassignment request' } });
    const simultaneous = await Promise.all([removal(), removal()]);
    assert.deepEqual(simultaneous.map(result => result.status).sort(), [201,409]);
    assert.equal((await request(`/api/staff/inquiries/${unrelated}/removal-request`, { method: 'POST', cookie: editorCookie, body: {} })).status, 403);
    assert.equal((await pool.query('SELECT inquiry_owner_staff_id FROM srca_demo.inquiry WHERE inquiry_id=$1', [own])).rows[0].inquiry_owner_staff_id, editor.id);
    const pending = await request(`/api/staff/inquiries/${own}/removal-requests`, { cookie: admin });
    assert.equal(pending.json.items.length, 1);
    const decline = `/api/staff/inquiries/${own}/removal-requests/${pending.json.items[0].id}/decline`;
    assert.equal((await request(decline, { method: 'POST', cookie: editorCookie })).status, 403);
    assert.equal((await request(decline, { method: 'POST', cookie: admin })).status, 204);
    assert.equal((await removal()).status, 201);
    assert.equal((await assign(own, null, admin)).status, 204);
    assert.equal((await pool.query('SELECT inquiry_owner_staff_id FROM srca_demo.inquiry WHERE inquiry_id=$1', [own])).rows[0].inquiry_owner_staff_id, null);
    assert.equal((await request(`/api/staff/inquiries/${own}/removal-requests`, { cookie: admin })).json.items.length, 0);
    assert.equal((await request('/api/staff/inquiries', { cookie: editorCookie })).json.items.some(item => item.id === own), false);
    assert.equal((await request(`/api/staff/inquiries/${own}/notifications`, { cookie: editorCookie })).status, 403);
    assert.equal((await assign(own, editor.id, editorCookie)).status, 403);
    // Field privacy: Editors see their own work; Viewers receive approved summaries only.
    const fieldBody = suffix => ({ clientId: prefix + suffix, type: 'school_fee', title: 'Fictional policy test',
      community: 'Fictional community', site: 'Fictional school', visitDate: '2026-12-02',
      participantReference: 'PRIVATE-QA-REFERENCE', notes: 'PRIVATE-QA-NOTES', amount: 20,
      involvesChild: false, consent: { participant: true, guardian: false, publicShare: false },
      peopleInMedia: [], privateEvidence: [] });
    const createdField = await request('/api/staff/field-entries', { method: 'POST', cookie: editorCookie, body: fieldBody('-field-editor') });
    assert.equal(createdField.status, 201); const fieldId = createdField.json.item.id;
    const review = (id, cookie) => request('/api/staff/field-entries/' + id, { method: 'PATCH', cookie, body: { status: 'approved' } });
    assert.equal((await review(fieldId, editorCookie)).status, 403);
    assert.equal((await request('/api/staff/field-entries', { cookie: viewerCookie })).json.items.some(item => item.id === fieldId), false);
    assert.equal((await review(fieldId, admin)).status, 204);
    const summary = (await request('/api/staff/field-entries', { cookie: viewerCookie })).json.items.find(item => item.id === fieldId);
    assert(summary.summaryOnly); assert(!JSON.stringify(summary).includes('PRIVATE-QA'));
    for (const key of ['notes','participantReference','privateEvidence','amount','consent']) assert.equal(Object.hasOwn(summary,key), false);
    const privateOwn = (await request('/api/staff/field-entries', { cookie: editorCookie })).json.items.find(item => item.id === fieldId);
    assert.equal(privateOwn.notes, 'PRIVATE-QA-NOTES');
    const adminField = await request('/api/staff/field-entries', { method: 'POST', cookie: admin, body: fieldBody('-field-admin') });
    assert.equal(adminField.status, 201); const ownAdminField = adminField.json.item.id;
    // Unapproved Admin work stays hidden from Editors; policy (Dec 2 2026): an Admin may approve their own field work.
    assert.equal((await request('/api/staff/field-entries', { cookie: editorCookie })).json.items.some(item => item.id === ownAdminField), false);
    assert.equal((await review(ownAdminField, admin)).status, 204, 'Admins may approve their own field work');
    const reviewer = await create('reviewer', 'Admin'); const reviewerCookie = await login(reviewer.email);
    assert.equal((await review(ownAdminField, reviewerCookie)).status, 409, 'A decided record cannot be decided twice');
    assert.equal((await request('/api/staff/media/story/review', { method: 'POST', cookie: editorCookie, body: { confirmed: true } })).status, 403);
    const viewerMedia = await request('/api/staff/media', { cookie: viewerCookie });
    assert.equal(viewerMedia.status, 200);
    assert(viewerMedia.json.items.every(item => item.status === 'published' && !Object.hasOwn(item,'fingerprint')));

    // Staff with existing references are deactivated, not removed with their history.
    assert.equal((await request('/api/staff/users/' + editor.id, { method: 'DELETE', cookie: admin })).status, 409);
    assert.equal((await request('/api/staff/users/' + editor.id, { method: 'PATCH', cookie: admin, body: { ...editor, password: '', active: false } })).status, 200);
    assert.equal((await request('/auth/password', { method: 'POST', body: { email: editor.email, password: newPassword } })).status, 401);
    // The viewer signed in, so the audit log now names them and they can only be deactivated (history is kept).
    assert.equal((await request('/api/staff/users/' + viewer.id, { method: 'DELETE', cookie: admin })).status, 409);
    assert.equal((await request('/api/staff/users/' + viewer.id, { method: 'PATCH', cookie: admin, body: { ...viewer, password: '', active: false } })).status, 200);
    assert.equal((await request('/auth/me', { cookie: viewerCookie })).status, 401);
    // Someone who never signed in or acted has no history and can be removed with their credentials.
    const neverSignedIn = await create('never', 'Viewer');
    assert.equal((await request('/api/staff/users/' + neverSignedIn.id, { method: 'DELETE', cookie: admin })).status, 204);
    assert.equal((await pool.query('SELECT * FROM srca_demo.staff_login_credentials WHERE staff_id=$1', [neverSignedIn.id])).rowCount, 0);
  } finally {
    if (child && child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit'); }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const staffIds = (await client.query('SELECT staff_id FROM srca_demo.staff WHERE staff_email LIKE $1', [prefix + '%'])).rows.map(row => row.staff_id);
      const inquiries = (await client.query('SELECT inquiry_id FROM srca_demo.inquiry WHERE inquiry_email LIKE $1', [prefix + '%'])).rows.map(row => row.inquiry_id);
      await client.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id=ANY($1::text[]) OR (entity_type=\'inquiry\' AND entity_id=ANY($2::text[]))', [staffIds, inquiries]);
      await client.query('DELETE FROM srca_demo.local_notification_outbox WHERE inquiry_id=ANY($1::text[])', [inquiries]);
      await client.query('DELETE FROM srca_demo.inquiry_support_interest WHERE inquiry_id=ANY($1::text[])', [inquiries]);
      await client.query('DELETE FROM srca_demo.inquiry_removal_request WHERE inquiry_id=ANY($1::text[])', [inquiries]);
      await client.query('DELETE FROM srca_demo.inquiry WHERE inquiry_id=ANY($1::text[])', [inquiries]);
      const fields = (await client.query('SELECT field_entry_id FROM srca_demo.field_entry_detail WHERE client_id LIKE $1', [prefix + '%'])).rows.map(row => row.field_entry_id);
      await client.query('DELETE FROM srca_demo.field_entry_detail WHERE field_entry_id=ANY($1::bigint[])', [fields]);
      await client.query('DELETE FROM srca_demo.field_entry WHERE field_entry_id=ANY($1::bigint[])', [fields]);
      await client.query('DELETE FROM srca_demo.staff WHERE staff_id=ANY($1::text[])', [staffIds]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); await pool.end(); }
  }
});
