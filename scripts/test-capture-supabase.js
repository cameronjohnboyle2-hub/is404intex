// Run only against this repository's approved Supabase test project.
// Creates only run-owned, fictional fixtures and removes them even on assertion failure.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createServer } = require('node:net');
const { once } = require('node:events');
const { createPool } = require('../database/connection');
const { hashPassword } = require('../staff-passwords');

async function main() {
  assert.notEqual(process.env.NODE_ENV, 'production');
  assert.equal(process.env.ENABLE_SUPABASE_LOCAL_TESTING, 'true');
  const pool = createPool({ target: 'supabase' });
  const prefix = 'capture-supa-qa-' + randomUUID();
  const staff = ['admin', 'editor', 'viewer'].map(role => ({ id: prefix + '-' + role, email: prefix + '-' + role + '@example.invalid', role }));
  const [admin, editor, viewer] = staff;
  const ids = staff.map(person => person.id);
  const password = randomBytes(24).toString('hex');
  const hash = await hashPassword(password);
  let child;
  let wrote = false;
  try {
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    const origin = 'http://127.0.0.1:' + port;
    for (const person of staff) {
      wrote = true;
      await pool.query("INSERT INTO srca_demo.staff (staff_id, staff_first_name, staff_last_name, staff_email, staff_role, staff_access_active) VALUES ($1,'Fictional','Capture QA',$2,$3,true)", [person.id, person.email, person.role[0].toUpperCase() + person.role.slice(1)]);
    }
    child = spawn(process.execPath, ['server.js', '--local-http'], { stdio: 'ignore', env: {
      ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), DATABASE_TARGET: 'supabase',
      ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_LOCAL_INQUIRIES: 'true', ENABLE_ADAPTIVE_CAPTURE: 'true',
      CAPTURE_VOICE_MODE: 'off', GOOGLE_CLIENT_ID: '', FACEBOOK_APP_ID: '', FACEBOOK_APP_SECRET: '',
      STAFF_PASSWORD_HASHES: JSON.stringify(Object.fromEntries(staff.map(person => [person.email, hash]))),
    } });
    const call = async (label, route, expected, { method = 'GET', who, body } = {}) => {
      const response = await fetch(origin + route, { method, headers: { Origin: origin, ...(who?.cookie ? { Cookie: who.cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
      const type = response.headers.get('content-type') || '';
      const json = type.includes('application/json') ? await response.json() : (await response.text(), null);
      assert.equal(response.status, expected, label + (json?.code ? ' (' + json.code + ')' : ''));
      return { json, headers: response.headers };
    };
    let ready = false;
    for (let i = 0; i < 70; i++) {
      if (child.exitCode !== null) throw new Error('Local Express test server exited.');
      try { await call('anonymous check', '/auth/me', 401); ready = true; break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(ready);
    for (const person of staff) {
      const r = await call('fixture login', '/auth/password', 200, { method: 'POST', body: { email: person.email, password } });
      person.cookie = r.headers.get('set-cookie').split(';')[0];
    }
    const cap = '/api/staff/capture';
    await call('anonymous catalog is private', cap + '/catalog', 401);
    await call('viewer denied', cap + '/catalog', 403, { who: viewer });
    await call('editor cannot manage', cap + '/templates', 403, { who: editor });
    await call('admin form page', '/staff/admin/capture/forms', 200, { who: admin });
    await call('field capture page', '/staff/field/capture/', 200, { who: editor });
    const title = prefix + ' fictional form';
    const created = (await call('create draft', cap + '/templates', 201, { who: admin, method: 'POST', body: { title, fields: [] } })).json.item;
    const path = cap + '/templates/' + created.id;
    const field = randomUUID();
    const draft = (await call('save required number field', path + '/draft', 200, { who: admin, method: 'PUT', body: { title, expectedRevision: 1, fields: [{ id: field, label: 'Count', type: 'number', integerOnly: true, required: true }] } })).json.item;
    const before = (await call('editor catalog before publish', cap + '/catalog', 200, { who: editor })).json.items;
    assert(!JSON.stringify(before).includes(title));
    const pub = (await call('publish', path + '/publish', 200, { who: admin, method: 'POST', body: { draftVersionId: draft.id, expectedRevision: draft.revision } })).json.item;
    const after = (await call('editor catalog after publish', cap + '/catalog', 200, { who: editor })).json.items;
    assert(JSON.stringify(after).includes(title));
    const answers = { [field]: '3' };
    const payload = { clientSubmissionId: prefix, kind: 'form', templateVersionId: pub.versionId, visitDate: new Date().toISOString().slice(0,10), answers, note: null };
    const record = (await call('submit form', cap + '/records', 201, { who: editor, method: 'POST', body: payload })).json.item;
    const retry = (await call('retry same submission', cap + '/records', 200, { who: editor, method: 'POST', body: payload })).json.item;
    assert.equal(retry.id, record.id);
    const check = await pool.query("SELECT status, answers->>$2 AS value FROM srca_demo.capture_record WHERE id=$1", [record.id, field]);
    assert.deepEqual(check.rows, [{ status: 'pending', value: '3' }]);
    console.log('PASS Supabase: Admin creates, edits and publishes; draft stays private; Editor submits; retry deduplicates; Viewer/anonymous denied; PostgreSQL confirms the saved answer.');
  } finally {
    if (child && child.exitCode === null) {
      const ended = once(child, 'exit');
      child.kill(); await ended;
    }
    try {
      if (wrote) {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          await c.query('DELETE FROM srca_demo.capture_record WHERE submitted_by = ANY($1::text[])', [ids]);
          await c.query('DELETE FROM srca_demo.capture_template_version WHERE created_by = ANY($1::text[])', [ids]);
          await c.query('DELETE FROM srca_demo.capture_template WHERE created_by = ANY($1::text[])', [ids]);
          await c.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id = ANY($1::text[])', [ids]);
          await c.query('DELETE FROM srca_demo.staff WHERE staff_id = ANY($1::text[])', [ids]);
          await c.query('COMMIT');
          console.log('PASS Supabase: run-owned fictional fixtures removed.');
        } catch (e) { await c.query('ROLLBACK'); throw e; }
        finally { c.release(); }
      }
    } finally { await pool.end(); }
  }
}
main().catch(error => { console.error('Capture Supabase test failed:', error.code || error.message); process.exitCode = 1; });
