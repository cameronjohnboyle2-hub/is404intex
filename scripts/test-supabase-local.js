// API/database verification uses Node.js to check guarded Supabase development workflows using fictional records. Fixtures are test evidence, not proof of deployed services.
// Opt-in local Express -> shared Supabase check. Uses fictional, run-owned fixtures only.
// No schema changes, resets, existing content edits, or stored password changes.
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
  const contentId = `${marker}-draft`;
  const clientIds = ['school_fee', 'wash_station', 'private'].map(type => `${marker}-${type}`);
  const createdStaff = [];
  let fixturesStarted = false;
  let child;
  let cookie;
  let stage = 'preflight';
  async function request(route, method = 'GET', body, authenticated = true) {
    const response = await fetch(origin + route, {
      method, headers: { Origin: origin, ...(authenticated && cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let json; try { json = JSON.parse(text); } catch {}
    return { status: response.status, json, headers: response.headers };
  }
  try {
    // Fail on an occupied port before creating fixtures or contacting another server.
    await new Promise((resolve, reject) => {
      const probe = require('node:net').createServer(); probe.once('error', reject);
      probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    });
    stage = 'schema prerequisites';
    const requiredTables = ['staff_login_credentials', 'inquiry_removal_request'];
    const missingTables = [];
    for (const table of requiredTables) {
      if (!(await pool.query('SELECT to_regclass($1)::text AS relation', [`srca_demo.${table}`])).rows[0].relation) missingTables.push(table);
    }
    if (missingTables.length) {
      console.error('Missing required application tables:', missingTables.join(', '));
      const error = new Error('Application migrations are required before this check.');
      error.code = 'SCHEMA_PREREQUISITES_MISSING'; throw error;
    }
    stage = 'shared project preflight';
    // Do not inherit the local PostgreSQL fixture ID from the laptop environment.
    const projectId = process.env.SUPABASE_TEST_PROJECT_ID || 'P1';
    assert.equal((await pool.query('SELECT 1 FROM srca_demo.project WHERE project_id=$1', [projectId])).rowCount, 1,
      'The configured shared field project must exist.');
    // Database password records override environment hashes. Reuse only accounts without
    // stored credentials; never reset an existing person's password for this check.
    stage = 'independent staff fixtures';
    const admins = (await pool.query(`
      SELECT s.staff_id, lower(trim(s.staff_email)) AS email FROM srca_demo.staff s
      WHERE s.staff_access_active=true AND lower(trim(s.staff_role))='admin'
        AND s.staff_email IS NOT NULL AND trim(s.staff_email)<>''
        AND NOT EXISTS (SELECT 1 FROM srca_demo.staff_login_credentials c WHERE c.staff_id=s.staff_id)
      ORDER BY s.staff_id LIMIT 2
    `)).rows;
    while (admins.length < 2) {
      const fixtureEmail = `${marker}-${admins.length}@example.invalid`;
      fixturesStarted = true;
      const added = (await pool.query(`
        INSERT INTO srca_demo.staff (staff_first_name,staff_last_name,staff_email,staff_role,staff_access_active)
        VALUES ('Fictional','Integration QA',$1,'Admin',true) RETURNING staff_id,staff_email AS email
      `, [fixtureEmail])).rows[0];
      createdStaff.push(added); admins.push(added);
    }
    const [submitter, reviewer] = admins;
    assert.notEqual(submitter.staff_id, reviewer.staff_id);
    const password = randomBytes(24).toString('base64url');
    const hashes = Object.fromEntries(admins.map(admin => {
      const salt = randomBytes(16);
      return [admin.email, { salt: salt.toString('hex'), hash: scryptSync(password, salt, 64).toString('hex') }];
    }));
    // The content API edits existing text rows only. Seed a private test-owned row,
    // rather than touching LOCAL-MISSION or any other shared business draft.
    stage = 'isolated content fixture';
    fixturesStarted = true;
    assert.equal((await pool.query(`
      INSERT INTO srca_demo.content
        (content_id,page_id,section_key,display_order,content_type,content_title,
         content_draft_text,content_draft_saved_at,content_publication_state)
      SELECT $1,page_id,$2,9999,'text','Fictional integration draft',$2,now(),'draft'
      FROM srca_demo.page WHERE page_key='local-home'
    `, [contentId, marker])).rowCount, 1, 'Exactly one local-home page is required.');
    stage = 'server startup';
    child = spawn(process.execPath, ['server.js', '--local-http'], {
      cwd: require('node:path').join(__dirname, '..'),
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'test',
        DATABASE_TARGET: 'supabase', FIELD_PROJECT_ID: projectId, ENABLE_SUPABASE_LOCAL_TESTING: 'true',
        ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_LOCAL_INQUIRIES: 'true',
        STAFF_PASSWORD_HASHES: JSON.stringify(hashes) }, stdio: 'ignore',
    });
    let spawnError;
    child.on('error', error => { spawnError = error; });
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (spawnError || child.exitCode !== null) throw new Error('Test server exited.');
      try { ready = (await request('/auth/me')).status === 401; } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(ready, 'Test server must start.');
    async function login(admin) {
      const result = await request('/auth/password', 'POST', { email: admin.email, password }, false);
      assert.equal(result.status, 200, 'Temporary process-only sign-in must succeed.');
      const header = result.headers.get('set-cookie'); assert(header);
      cookie = header.split(';')[0];
      assert.equal((await request('/auth/me')).json.staffId, admin.staff_id);
    }
    stage = 'authentication and pages';
    assert.equal((await request('/api/staff/content', 'GET', undefined, false)).status, 401);
    await login(submitter);
    for (const route of ['/', '/staff/sign-in', '/staff/admin', '/staff/field/',
      '/staff/field/school_fee', '/staff/field/wash_station', '/api/public/impact',
      '/api/public-content', '/api/public/home-content', '/api/staff/content', '/api/staff/inquiries',
      '/api/staff/field-entries', '/api/staff/public-results', '/api/staff/media', '/api/public/local-media']) {
      assert.equal((await request(route)).status, 200, route);
    }
    const content = await request('/api/staff/content');
    assert(Array.isArray(content.json.items));
    assert(content.json.items.some(item => item.id === contentId));
    console.log('PASS: anonymous denial, independent staff identities, pages and database feeds.');
    stage = 'private draft persistence';
    assert.equal((await request(`/api/staff/content/${contentId}`, 'PATCH', {
      action: 'save', body: `${marker} edited`,
    })).status, 204);
    const draft = (await pool.query('SELECT content_draft_text,content_publication_state FROM srca_demo.content WHERE content_id=$1', [contentId])).rows[0];
    assert.equal(draft.content_draft_text, `${marker} edited`);
    assert.equal(draft.content_publication_state, 'draft');
    assert(!JSON.stringify((await request('/api/public/home-content', 'GET', undefined, false)).json).includes(marker));
    console.log('PASS: isolated draft persists and stays private; existing drafts untouched.');
    stage = 'inquiry workflow';
    const inquiry = await request('/api/inquiries', 'POST', {
      contact: { name: 'Fictional integration check', email, phone: '' }, organization: '', location: '',
      supportInterests: ['volunteer'], givingRange: '', program: '', message: marker, consentToContact: true,
    }, false);
    assert.equal(inquiry.status, 201); const id = inquiry.json.id;
    assert.equal((await request(`/api/staff/inquiries/${id}/assign`, 'POST', { staffId: submitter.staff_id })).status, 204);
    assert.equal((await request(`/api/staff/inquiries/${id}`, 'PATCH', { status: 'responded' })).status, 204);
    assert.equal((await pool.query('SELECT inquiry_responded_by_staff_id FROM srca_demo.inquiry WHERE inquiry_id=$1', [id])).rows[0].inquiry_responded_by_staff_id, submitter.staff_id);
    assert.equal((await request('/api/staff/inquiries-export')).status, 200);
    console.log('PASS: inquiry create, assign, respond, export and persistence.');
    stage = 'field workflow';
    for (const [index, type] of ['school_fee', 'wash_station', 'school_fee'].entries()) {
      await login(submitter);
      const publicShare = index !== 2;
      const entry = {
        clientId: clientIds[index], projectId, type, title: 'Fictional integration check', community: 'Fictional QA',
        site: 'Fictional QA', visitDate: new Date().toISOString().slice(0, 10), participantReference: marker,
        notes: marker, amount: type === 'school_fee' ? 25 : null, involvesChild: index === 0,
        consent: { participant: true, guardian: index === 0, publicShare }, peopleInMedia: [], privateEvidence: [],
      };
      const created = await request('/api/staff/field-entries', 'POST', entry);
      assert.equal(created.status, 201); const fieldId = created.json.item.id;
      const retry = await request('/api/staff/field-entries', 'POST', entry);
      assert.equal(retry.status, 200); assert.equal(retry.json.item.id, fieldId);
      assert.equal((await request('/api/staff/field-entries', 'POST', { ...entry, title: 'Different retry' })).status, 409);
      assert.equal((await pool.query('SELECT count(*)::int AS n FROM srca_demo.local_field_test_detail WHERE client_id=$1', [entry.clientId])).rows[0].n, 1);
      const visible = async () => (await request('/api/staff/public-results')).json.items.some(item => item.id === fieldId);
      assert.equal(await visible(), false, 'Pending entries must stay out of public results.');
      // Policy: an Admin may approve their own submission (the submitter here is an Admin).
      assert.equal((await request(`/api/staff/field-entries/${fieldId}`, 'PATCH', { status: 'approved' })).status, 204,
        'An Admin can approve their own record.');
      assert.equal((await request(`/api/staff/field-entries/${fieldId}`, 'PATCH', { status: 'approved' })).status, 409,
        'A decided record cannot be decided twice.');
      const checked = (await pool.query('SELECT project_id,field_review_status,field_reviewed_by_staff_id FROM srca_demo.field_entry WHERE field_entry_id=$1', [fieldId])).rows[0];
      assert.equal(checked.project_id, projectId); assert.equal(checked.field_review_status, 'approved');
      assert.equal(checked.field_reviewed_by_staff_id, submitter.staff_id);
      assert.equal(await visible(), publicShare, 'Approval must still respect public-sharing consent.');
    }
    console.log('PASS: both field types, idempotent retries, Admin self-approval and consent gates.');
    stage = 'logout';
    assert.equal((await request('/auth/logout', 'POST')).status, 200);
    assert.equal((await request('/auth/me')).status, 401);
    console.log('PASS: logout revokes the session.');
  } catch (error) {
    // Never print assertion payloads, response bodies, emails or connection strings.
    console.error(`Check failed during ${stage}:`, /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'VALIDATION_FAILED');
    throw error;
  } finally {
    try {
      if (child?.pid && child.exitCode === null) {
        const exited = once(child, 'exit'); child.kill('SIGTERM');
        const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
        try { await exited; } finally { clearTimeout(timer); }
      }
    } finally {
      if (!fixturesStarted) {
        await pool.end();
      } else {
      let client;
      try {
        client = await pool.connect(); await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '5s'");
        const inquiries = (await client.query('SELECT inquiry_id FROM srca_demo.inquiry WHERE inquiry_email=$1 AND inquiry_message=$2', [email, marker])).rows;
        for (const row of inquiries) {
          await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='inquiry' AND entity_id=$1", [row.inquiry_id]);
          await client.query('DELETE FROM srca_demo.local_notification_outbox WHERE inquiry_id=$1', [row.inquiry_id]);
          await client.query('DELETE FROM srca_demo.inquiry_support_interest WHERE inquiry_id=$1', [row.inquiry_id]);
          await client.query('DELETE FROM srca_demo.inquiry WHERE inquiry_id=$1 AND inquiry_email=$2', [row.inquiry_id, email]);
        }
        const entries = (await client.query('SELECT field_entry_id FROM srca_demo.local_field_test_detail WHERE client_id=ANY($1::text[])', [clientIds])).rows;
        for (const row of entries) {
          await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='field_entry' AND entity_id=$1", [String(row.field_entry_id)]);
          await client.query('DELETE FROM srca_demo.local_field_test_detail WHERE field_entry_id=$1 AND client_id=ANY($2::text[])', [row.field_entry_id, clientIds]);
          await client.query('DELETE FROM srca_demo.field_entry WHERE field_entry_id=$1', [row.field_entry_id]);
        }
        await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='content' AND entity_id=$1", [contentId]);
        await client.query("DELETE FROM srca_demo.content WHERE content_id=$1 AND section_key=$2 AND content_publication_state='draft'", [contentId, marker]);
        for (const staff of createdStaff) {
          await client.query('DELETE FROM srca_demo.staff WHERE staff_id=$1 AND staff_email=$2', [staff.staff_id, staff.email]);
        }
        await client.query('COMMIT');
        console.log('Cleanup complete: run-owned fixtures removed; test server stopped.');
      } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        console.error('Cleanup failed; inspect run-owned fixtures with marker:', marker);
        throw error;
      } finally { client?.release(); await pool.end(); }
      }
    }
  }
}
main().catch(error => {
  console.error('Supabase local check failed:', /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'VALIDATION_FAILED');
  process.exitCode = 1;
});
