// Full local HTTP integration test. Creates only uniquely named fictional staff/inquiries.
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
    assert.equal(duplicate.status, 409);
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
    assert.equal((await request('/api/staff/assignable-staff', { cookie: editorCookie })).status, 200);
    assert.equal((await request(`/api/staff/inquiries/${own}/notifications`, { cookie: editorCookie })).status, 200);
    assert.equal((await request(`/api/staff/inquiries/${unrelated}/notifications`, { cookie: editorCookie })).status, 403);
    assert.equal((await assign(unrelated, editor.id, editorCookie)).status, 403);
    assert.equal((await request(`/api/staff/inquiries/${unrelated}`, { method: 'PATCH', cookie: editorCookie, body: { status: 'responded' } })).status, 403);
    assert.equal((await request(`/api/staff/inquiries/${own}`, { method: 'PATCH', cookie: editorCookie, body: { status: 'responded' } })).status, 204);
    const csv = await request('/api/staff/inquiries-export', { cookie: editorCookie });
    assert.equal(csv.status, 200); assert(csv.text.includes(prefix + '-owned')); assert(!csv.text.includes(prefix + '-unrelated'));
    assert.equal((await request('/api/staff/inquiries-export', { cookie: viewerCookie })).status, 403);
    assert.equal((await assign(own, other.id, editorCookie)).status, 204);
    assert.equal((await request(`/api/staff/inquiries/${own}/notifications`, { cookie: editorCookie })).status, 403);
    assert.equal((await assign(own, editor.id, editorCookie)).status, 403);
    // Staff with existing references are deactivated, not removed with their history.
    assert.equal((await request('/api/staff/users/' + editor.id, { method: 'DELETE', cookie: admin })).status, 409);
    assert.equal((await request('/api/staff/users/' + editor.id, { method: 'PATCH', cookie: admin, body: { ...editor, password: '', active: false } })).status, 200);
    assert.equal((await request('/auth/password', { method: 'POST', body: { email: editor.email, password: newPassword } })).status, 401);
    assert.equal((await request('/api/staff/users/' + viewer.id, { method: 'DELETE', cookie: admin })).status, 204);
    assert.equal((await request('/auth/me', { cookie: viewerCookie })).status, 401);
    assert.equal((await pool.query('SELECT * FROM srca_demo.staff_login_credentials WHERE staff_id=$1', [viewer.id])).rowCount, 0);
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
      await client.query('DELETE FROM srca_demo.inquiry WHERE inquiry_id=ANY($1::text[])', [inquiries]);
      await client.query('DELETE FROM srca_demo.staff WHERE staff_id=ANY($1::text[])', [staffIds]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); await pool.end(); }
  }
});
