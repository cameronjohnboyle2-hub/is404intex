// Local Express -> shared Supabase integration check. No existing rows are deleted.
// Temporary credentials stay in this process; synthetic test rows are cleaned in finally.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const { createPool } = require('../database/connection');
const port = 3468;
const origin = `http://127.0.0.1:${port}`;

async function main() {
  const pool = createPool({ target: 'supabase' });
  const marker = `supabase-local-qa-${randomUUID()}`;
  const email = `${marker}@example.invalid`;
  let child;
  let cookie;
  let originalDraft;
  let savedDraftAt;
  async function request(route, method = 'GET', body, authenticated = true) {
    const response = await fetch(origin + route, {
      method, headers: { Origin: origin, ...(authenticated && cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual',
    });
    const text = await response.text();
    let json; try { json = JSON.parse(text); } catch {}
    return { status: response.status, json, text, headers: response.headers };
  }
  try {
    const admin = (await pool.query(`
      SELECT staff_id, lower(trim(staff_email)) AS email FROM srca_demo.staff
      WHERE staff_access_active=true AND lower(trim(staff_role))='admin' LIMIT 1
    `)).rows[0];
    assert(admin, 'An active shared test Admin is required.');
    // Fail on an occupied port before starting or contacting any existing server.
    await new Promise((resolve, reject) => {
      const probe = require('node:net').createServer(); probe.once('error', reject);
      probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    });
    const password = randomBytes(24).toString('base64url');
    const salt = randomBytes(16);
    const hashes = { [admin.email]: { salt: salt.toString('hex'), hash: scryptSync(password, salt, 64).toString('hex') } };
    child = spawn(process.execPath, ['server.js', '--local-http'], {
      cwd: require('node:path').join(__dirname, '..'),
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'test',
        DATABASE_TARGET: 'supabase', ENABLE_SUPABASE_LOCAL_TESTING: 'true',
        ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_LOCAL_INQUIRIES: 'true',
        STAFF_PASSWORD_HASHES: JSON.stringify(hashes) }, stdio: 'ignore',
    });
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (child.exitCode !== null) throw new Error('Test server exited.');
      try { ready = (await request('/auth/me')).status === 401; } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(ready, 'Test server must start.');
    assert.equal((await request('/api/staff/content', 'GET', undefined, false)).status, 401);
    const login = await request('/auth/password', 'POST', { email: admin.email, password });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await request('/auth/me')).json.role, 'Admin');
    console.log('PASS: shared staff authentication and anonymous access denial.');
    for (const route of ['/', '/staff/sign-in', '/staff/admin', '/staff/field/', '/api/public/impact',
      '/api/public-content', '/api/public/home-content', '/api/staff/content', '/api/staff/inquiries',
      '/api/staff/field-entries', '/api/staff/public-results', '/api/staff/media', '/api/public/local-media']) {
      assert.equal((await request(route)).status, 200, route);
    }
    assert.equal((await request('/api/staff/content')).json.items.length, 6);
    console.log('PASS: public/staff pages and database-backed feed routes.');

    originalDraft = (await pool.query("SELECT content_draft_text,content_draft_saved_at::text,content_draft_saved_by_staff_id FROM srca_demo.content WHERE content_id='LOCAL-MISSION'")).rows[0];
    const edited = await request('/api/staff/content/LOCAL-MISSION', 'PATCH', {
      action: 'save', body: marker,
    });
    assert.equal(edited.status, 204);
    const draft = (await pool.query("SELECT content_draft_text,content_draft_saved_at::text FROM srca_demo.content WHERE content_id='LOCAL-MISSION'")).rows[0];
    assert.equal(draft.content_draft_text, marker); savedDraftAt = draft.content_draft_saved_at;
    console.log('PASS: content draft API writes persist in Supabase.');

    const inquiry = await request('/api/inquiries', 'POST', {
      contact: { name: 'Fictional integration check', email, phone: '' }, organization: '', location: '',
      supportInterests: ['volunteer'], givingRange: '', program: '', message: marker, consentToContact: true,
    }, false);
    assert.equal(inquiry.status, 201); const id = inquiry.json.id;
    assert.equal((await request(`/api/staff/inquiries/${id}/assign`, 'POST', { staffId: admin.staff_id })).status, 204);
    assert.equal((await request(`/api/staff/inquiries/${id}`, 'PATCH', { status: 'responded' })).status, 204);
    const saved = (await pool.query('SELECT inquiry_responded_by_staff_id FROM srca_demo.inquiry WHERE inquiry_id=$1', [id])).rows[0];
    assert.equal(saved.inquiry_responded_by_staff_id, admin.staff_id);
    assert.equal((await request('/api/staff/inquiries-export')).status, 200);
    console.log('PASS: inquiry create/assign/respond/export and Supabase persistence.');

    const field = await request('/api/staff/field-entries', 'POST', {
      clientId: marker, type: 'school_fee', title: 'Fictional integration check', community: 'Fictional QA',
      site: 'Fictional QA', visitDate: '2026-12-02', participantReference: '', notes: marker, amount: null,
      involvesChild: false, consent: { participant: true, guardian: false, publicShare: false },
      peopleInMedia: [], privateEvidence: [],
    });
    assert.equal(field.status, 201); const fieldId = field.json.item.id;
    assert.equal((await request(`/api/staff/field-entries/${fieldId}`, 'PATCH', { status: 'approved' })).status, 204);
    const checked = (await pool.query('SELECT project_id,field_review_status FROM srca_demo.field_entry WHERE field_entry_id=$1', [fieldId])).rows[0];
    assert.equal(checked.project_id, process.env.FIELD_PROJECT_ID); assert.equal(checked.field_review_status, 'approved');
    console.log('PASS: field submission/review persists against the configured shared project.');
    assert.equal((await request('/auth/logout', 'POST')).status, 200);
    assert.equal((await request('/auth/me')).status, 401);
    console.log('PASS: logout revokes the session.');
  } finally {
    if (child && child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit'); }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inquiries = (await client.query('SELECT inquiry_id FROM srca_demo.inquiry WHERE inquiry_email=$1', [email])).rows;
      for (const row of inquiries) {
        await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='inquiry' AND entity_id=$1", [row.inquiry_id]);
        await client.query('DELETE FROM srca_demo.local_notification_outbox WHERE inquiry_id=$1', [row.inquiry_id]);
        await client.query('DELETE FROM srca_demo.inquiry_support_interest WHERE inquiry_id=$1', [row.inquiry_id]);
        await client.query('DELETE FROM srca_demo.inquiry WHERE inquiry_id=$1 AND inquiry_email=$2', [row.inquiry_id, email]);
      }
      const entries = (await client.query('SELECT field_entry_id FROM srca_demo.local_field_test_detail WHERE client_id=$1', [marker])).rows;
      for (const row of entries) {
        await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='field_entry' AND entity_id=$1", [String(row.field_entry_id)]);
        await client.query('DELETE FROM srca_demo.local_field_test_detail WHERE field_entry_id=$1 AND client_id=$2', [row.field_entry_id, marker]);
        await client.query('DELETE FROM srca_demo.field_entry WHERE field_entry_id=$1', [row.field_entry_id]);
      }
      if (originalDraft) {
        const restored = await client.query(`
          UPDATE srca_demo.content SET content_draft_text=$1, content_draft_saved_at=$2,
            content_draft_saved_by_staff_id=$3
          WHERE content_id='LOCAL-MISSION' AND content_draft_text=$4
            AND ($5::timestamptz IS NULL OR content_draft_saved_at=$5)
        `, [originalDraft.content_draft_text, originalDraft.content_draft_saved_at,
          originalDraft.content_draft_saved_by_staff_id, marker, savedDraftAt]);
        if (savedDraftAt) assert.equal(restored.rowCount, 1, 'Concurrent draft edit detected; do not overwrite it.');
      }
      await client.query('COMMIT');
      console.log('Cleanup complete: synthetic records removed; temporary test server stopped.');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); await pool.end(); }
  }
}
main().catch(error => {
  console.error('Supabase local check failed:', error.code || 'VALIDATION_FAILED');
  process.exitCode = 1;
});
