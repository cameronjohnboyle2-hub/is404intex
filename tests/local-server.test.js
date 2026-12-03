// Run locally with: node --test tests/local-server.test.js
// Uses the existing local schema; removes only records created by this test.
const test = require('node:test');
const assert = require('node:assert/strict');
const https = require('node:https');
const { spawn } = require('node:child_process');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { Pool } = require('pg');

test('local HTTPS server: authentication, inquiry follow-up, permissions and database persistence', { timeout: 45000 }, async (t) => {
  const url = new URL(process.env.LOCAL_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Only local PostgreSQL is permitted');
  const pool = new Pool({ connectionString: url.toString() });
  const marker = `local-server-qa-${randomUUID()}`;
  const email = `${marker}@example.invalid`;
  let child;
  const fixtureStaffIds = [`${marker}-admin`, `${marker}-editor`];
  let output = '';
  const startedAt = new Date();
  let inquiryId;
  const port = Number(process.env.LOCAL_SERVER_TEST_PORT || 3447);
  const origin = `https://127.0.0.1:${port}`;
  function request(route, { method = 'GET', body, cookie, requestOrigin = origin } = {}) {
    return new Promise((resolve, reject) => {
      const req = https.request(origin + route, { method, rejectUnauthorized: false, headers: {
        Origin: requestOrigin, Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      } }, (res) => {
        let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; });
        res.on('end', () => { let json; try { json = JSON.parse(text); } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json }); });
      });
      req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  try {
    const admin = { staff_id: fixtureStaffIds[0], email: `${marker}-admin@example.invalid` };
    const staff = { staff_id: fixtureStaffIds[1], email: `${marker}-editor@example.invalid` };
    for (const [person, role] of [[admin, 'Admin'], [staff, 'Editor']]) {
      await pool.query(`INSERT INTO srca_demo.staff
        (staff_id,staff_first_name,staff_email,staff_role,staff_access_active)
        VALUES ($1,'Fictional server QA',$2,$3,true)`, [person.staff_id,person.email,role]);
    }
    const password = randomBytes(24).toString('hex');
    const hashes = {};
    for (const user of [admin, staff]) { const salt = randomBytes(16); hashes[user.email] = {
      salt: salt.toString('hex'), hash: scryptSync(password, salt, 64).toString('hex'),
    }; }
    // An occupied test port fails before spawning, avoiding accidental tests of an old server.
    const net = require('node:net');
    await new Promise((resolve, reject) => { const probe = net.createServer(); probe.once('error', reject);
      probe.listen(port, '127.0.0.1', () => probe.close(resolve)); });
    child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: {
      ...process.env, NODE_ENV: 'test', HTTPS_PORT: String(port), ENABLE_LOCAL_STAFF_AUTH: 'true',
      ENABLE_LOCAL_INQUIRIES: 'true', STAFF_PASSWORD_HASHES: JSON.stringify(hashes),
      GOOGLE_CLIENT_ID: '', FACEBOOK_APP_ID: '', FACEBOOK_APP_SECRET: '',
    }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (child.exitCode !== null) throw new Error('Test server exited: ' + output);
      try { ready = (await request('/auth/me')).status === 401; if (ready) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'Test server started');
    await t.test('rejects anonymous, invalid-password and foreign-origin access', async () => {
      assert.equal((await request('/api/staff/inquiries')).status, 401);
      assert.equal((await request('/auth/password', { method: 'POST', body: { email: admin.email, password: 'invalid' } })).status, 401);
      assert.equal((await request('/auth/password', { method: 'POST', requestOrigin: 'https://foreign.invalid', body: { email: admin.email, password } })).status, 403);
    });
    async function login(user) {
      const result = await request('/auth/password', { method: 'POST', body: { email: user.email, password } });
      assert.equal(result.status, 200); assert.match(result.headers['set-cookie'][0], /HttpOnly.*SameSite=Lax.*Secure/);
      return result.headers['set-cookie'][0].split(';')[0];
    }
    const adminCookie = await login(admin); const staffCookie = await login(staff);
    await t.test('returns database-backed roles and approved result collections', async () => {
      for (const [cookie, role] of [[adminCookie, 'Admin'], [staffCookie, 'Editor']]) {
        const session = await request('/auth/me', { cookie }); assert.equal(session.json.role, role);
        assert.equal(session.json.capabilities['results.read'], true);
        const result = await request('/api/staff/public-results', { cookie }); assert.equal(result.status, 200);
        assert.ok(Array.isArray(result.json.items));
        for (const item of result.json.items) {
          for (const forbidden of ['participantReference', 'notes', 'privateEvidence', 'email']) assert.equal(Object.hasOwn(item, forbidden), false);
        }
      }
    });
    await t.test('public form payload commits inquiry, multiple interests and preview only', async () => {
      const body = { contact: { name: marker, email, phone: '' }, organization: '=QA spreadsheet formula', location: 'Fictional QA location',
        supportInterests: ['donation', 'volunteer'], givingRange: 'under-500', program: 'education', message: marker, consentToContact: true };
      assert.equal((await request('/api/inquiries', { method: 'POST', requestOrigin: 'https://foreign.invalid', body })).status, 403);
      const result = await request('/api/inquiries', { method: 'POST', body });
      assert.equal(result.status, 201); inquiryId = result.json.id;
      const saved = await pool.query('SELECT * FROM srca_demo.inquiry WHERE inquiry_id=$1', [inquiryId]);
      assert.equal(saved.rows[0].inquiry_email, email); assert.equal(saved.rows[0].inquiry_contact_consent, true);
      assert.equal((await pool.query('SELECT * FROM srca_demo.inquiry_support_interest WHERE inquiry_id=$1', [inquiryId])).rowCount, 2);
      assert.equal((await pool.query('SELECT * FROM srca_demo.local_notification_outbox WHERE inquiry_id=$1', [inquiryId])).rowCount, 1);
      const list = await request('/api/staff/inquiries', { cookie: staffCookie });
      assert.ok(!list.json.items.some(item => item.id === inquiryId), 'An Editor must not receive unassigned contact details');
      assert.ok(list.json.summary.total > 0);
    });
    await t.test('Admin inquiry workflow persists; Editors cannot mutate unassigned inquiries', async () => {
      const scopedExport = await request('/api/staff/inquiries-export', { cookie: staffCookie });
      assert.equal(scopedExport.status, 403, 'Only an Admin may download the CSV');
      assert.equal((await request('/api/staff/assignable-staff', { cookie: staffCookie })).status, 403);
      for (const [route, method, body] of [
        [`/api/staff/inquiries/${inquiryId}/assign`, 'POST', { staffId: staff.staff_id }],
        [`/api/staff/inquiries/${inquiryId}`, 'PATCH', { status: 'responded' }],
      ]) assert.equal((await request(route, { method, body, cookie: staffCookie })).status, 403);
      assert.equal((await request(`/api/staff/inquiries/${inquiryId}/assign`, { method: 'POST', body: { staffId: staff.staff_id }, cookie: adminCookie, requestOrigin: 'https://foreign.invalid' })).status, 403);
      assert.equal((await request(`/api/staff/inquiries/${inquiryId}/assign`, { method: 'POST', body: { staffId: staff.staff_id }, cookie: adminCookie })).status, 204);
      assert.equal((await request(`/api/staff/inquiries/${inquiryId}`, { method: 'PATCH', body: { status: 'responded' }, cookie: adminCookie })).status, 204);
      const saved = (await pool.query('SELECT * FROM srca_demo.inquiry WHERE inquiry_id=$1', [inquiryId])).rows[0];
      assert.equal(saved.inquiry_owner_staff_id, staff.staff_id); assert.equal(saved.inquiry_responded_by_staff_id, admin.staff_id);
      assert.ok(saved.inquiry_responded_at); assert.equal(saved.inquiry_owner_notified_at, null);
      const audits = await pool.query("SELECT action,actor_staff_id FROM srca_demo.audit_log WHERE entity_type='inquiry' AND entity_id=$1", [inquiryId]);
      assert.deepEqual(audits.rows.map(r => r.action).sort(), ['assigned', 'marked_responded']);
      assert.ok(audits.rows.every(r => r.actor_staff_id === admin.staff_id));
      const previews = await request(`/api/staff/inquiries/${inquiryId}/notifications`, { cookie: adminCookie });
      assert.equal(previews.json.delivery, 'local_preview_only'); assert.equal(previews.json.items.length, 2);
      const csv = await request('/api/staff/inquiries-export', { cookie: adminCookie });
      assert.equal(csv.status, 200); assert.ok(csv.text.includes(email)); assert.ok(csv.text.includes("'=QA spreadsheet formula"));
    });
    await t.test('sign-in, failed sign-in, export and sign-out are logged with verified actors only', async () => {
      const events = async (action, actor) => (await pool.query(
        'SELECT actor_staff_id, entity_id, details FROM srca_demo.audit_log WHERE action=$1 AND occurred_at >= $2 AND ($3::text IS NULL OR actor_staff_id=$3)', [action, startedAt, actor])).rows;
      assert.equal((await events('sign_in', admin.staff_id)).length, 1);
      assert.equal((await events('sign_in', staff.staff_id)).length, 1);
      const failed = await events('sign_in_failed', null);
      assert.ok(failed.length >= 1);
      assert.ok(failed.every(row => row.actor_staff_id === null), 'failed sign-ins are never attributed to an employee');
      assert.ok(!JSON.stringify(failed).includes(admin.email) && !JSON.stringify(failed).includes('invalid'), 'no email or password in the event');
      const exported = await events('inquiries_exported', admin.staff_id);
      assert.equal(exported.length, 1, 'the CSV export is logged once, for the Admin');
      assert.ok(!(await events('inquiries_exported', staff.staff_id)).length);
      // Admin Activity log: Admin only, filterable and paged.
      assert.equal((await request('/api/staff/activity', { cookie: staffCookie })).status, 403);
      const log = await request(`/api/staff/activity?action=sign_in&employee=${admin.staff_id}&pageSize=5`, { cookie: adminCookie });
      assert.equal(log.status, 200); assert.equal(log.json.total, 1); assert.equal(log.json.items[0].employeeId, admin.staff_id);
      assert.equal((await request('/api/staff/activity?from=bad', { cookie: adminCookie })).status, 400);
    });
    await t.test('logout invalidates session', async () => {
      assert.equal((await request('/auth/logout', { method: 'POST', cookie: adminCookie })).status, 200);
      await new Promise(resolve => setTimeout(resolve, 200));
      assert.equal((await pool.query("SELECT 1 FROM srca_demo.audit_log WHERE action='sign_out' AND actor_staff_id=$1", [admin.staff_id])).rowCount, 1);
      assert.equal((await request('/auth/me', { cookie: adminCookie })).status, 401);
      assert.equal((await request('/api/staff/inquiries', { cookie: adminCookie })).status, 401);
    });
  } finally {
    if (child && child.exitCode === null) { child.kill('SIGTERM'); await new Promise(resolve => child.once('exit', resolve)); }
    // Match unique email too, so a failed HTTP response cannot strand this test's inquiry.
    const ids = (await pool.query('SELECT inquiry_id FROM srca_demo.inquiry WHERE inquiry_email=$1', [email])).rows.map(r => r.inquiry_id);
    const client = await pool.connect();
    try { await client.query('BEGIN'); for (const id of ids) {
      await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='inquiry' AND entity_id=$1", [id]);
      await client.query('DELETE FROM srca_demo.local_notification_outbox WHERE inquiry_id=$1', [id]);
      await client.query('DELETE FROM srca_demo.inquiry_support_interest WHERE inquiry_id=$1', [id]);
      await client.query('DELETE FROM srca_demo.inquiry WHERE inquiry_id=$1 AND inquiry_email=$2', [id, email]);
    }
    await client.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id=ANY($1::text[])', [fixtureStaffIds]);
    await client.query("DELETE FROM srca_demo.audit_log WHERE action='sign_in_failed' AND actor_staff_id IS NULL AND occurred_at >= $1", [startedAt]);
    await client.query('DELETE FROM srca_demo.staff WHERE staff_id=ANY($1::text[])', [fixtureStaffIds]);
    await client.query('COMMIT'); } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); await pool.end(); }
  }
});
