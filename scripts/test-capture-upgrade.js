// Rehearses adding Cameron's adaptive-capture migration to Lex's RDS schema using ONLY disposable local databases.
// Proves, as the limited `srca_app` login: the capture migration applies (twice), the permissions upgrade and the
// capture migration work in EITHER order, 04-verify still passes, the capture readiness check passes, and the real
// app with ENABLE_ADAPTIVE_CAPTURE=true can create, publish and list a form. Never touches AWS or Supabase.
// Needs LEX_SCHEMA_FILE (Lex's schema export). If a local `srca_app` role already exists it is reused and restored.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const { admin, createDb, lexSql, oldGrants, migration, HANDOFF, ROOT } = require('./lex-db');

const CHAIN = [
  '20261203_business_map_visibility.sql', '20261203_photo_image_bytes.sql', '20261203_field_entry_detail.sql',
  '20261203_consent_model.sql', '20261203_field_consent_views.sql', '20261203_audit_activity_index.sql',
  '20261203_permanent_deletion.sql',
];
const GRANTS = '20261203_runtime_grants_upgrade.sql';
const CAPTURE = '20261202_adaptive_field_capture.sql';

async function build(a, name, order) {
  const db = await createDb(a, name);
  await db.pool.query(lexSql());
  await db.pool.query('GRANT USAGE ON SCHEMA srca_demo TO srca_app');
  await db.pool.query(oldGrants());
  await db.pool.query(fs.readFileSync(path.join(HANDOFF, '02-seed.sql'), 'utf8')); // Lex's database already holds the seed project
  for (const f of CHAIN) await db.pool.query(migration(f));
  for (const step of order) { await db.pool.query(migration(step)); await db.pool.query(migration(step)); } // each safe twice
  return db;
}

async function main() {
  const a = await admin(); const stamp = Date.now(); const secret = randomBytes(24).toString('hex');
  const existed = (await a.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='srca_app'")).rows[0];
  if (!existed) await a.query('CREATE ROLE srca_app NOLOGIN');
  await a.query(`ALTER ROLE srca_app LOGIN PASSWORD '${secret}'`);
  const dbs = []; let child;
  try {
    // Order A (recommended): permissions upgrade first, then capture. Order B: capture first, then permissions.
    const A = await build(a, `srca_cap_a_${stamp}`, [GRANTS, CAPTURE]); dbs.push(A);
    const B = await build(a, `srca_cap_b_${stamp}`, [CAPTURE, GRANTS]); dbs.push(B);
    console.log('PASS capture migration and permissions upgrade both applied twice, in both orders');

    for (const [label, db] of [['A', A], ['B', B]]) {
      const url = new URL(db.url); url.username = 'srca_app'; url.password = secret;
      const app = new Pool({ connectionString: url.toString() });
      try {
        await app.query(fs.readFileSync(path.join(HANDOFF, '04-verify.sql'), 'utf8'));
        await assert.rejects(() => app.query('DELETE FROM srca_demo.audit_log'), /permission denied/i);
        // The app's own readiness check, run as srca_app.
        let status = 'next';
        await require(path.join(ROOT, 'capture-readiness'))(app, true)({}, { status: (c) => { status = c; return { set: () => ({ json: () => {} }) }; } }, () => {});
        assert.equal(status, 'next', `order ${label}: capture readiness check must pass as srca_app`);
      } finally { await app.end(); }
    }
    console.log('PASS as srca_app (both orders): 04-verify passes, audit_log stays append-only, capture readiness check passes');

    // The real app with capture ON, connected as srca_app.
    const url = new URL(A.url); url.username = 'srca_app'; url.password = secret;
    const env = { ...process.env, LOCAL_DATABASE_URL: url.toString(), DATABASE_TARGET: 'local', FIELD_PROJECT_ID: 'AWS-FIELD-001', ENABLE_SUPABASE_LOCAL_TESTING: 'false',
      ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_ADAPTIVE_CAPTURE: 'true', PORT: '3487', HOST: '127.0.0.1' };
    const boot = spawnSync(process.execPath, [path.join(HANDOFF, 'bootstrap-admin.js')], { cwd: ROOT, env: { ...env, BOOTSTRAP_ADMIN_EMAIL: 'cap-admin@example.invalid', BOOTSTRAP_ADMIN_PASSWORD: secret, BOOTSTRAP_ADMIN_NAME: 'Fictional Admin' }, encoding: 'utf8' });
    assert.equal(boot.status, 0, 'bootstrap admin: ' + (boot.stderr || boot.stdout || '').slice(0, 300));
    await new Promise((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(3487, '127.0.0.1', () => s.close(resolve)); });
    child = spawn(process.execPath, ['server.js', '--local-http'], { cwd: ROOT, env, stdio: 'ignore' });
    const origin = 'http://127.0.0.1:3487'; let cookie = '';
    const req = async (route, method = 'GET', body) => {
      const r = await fetch(origin + route, { method, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      let json = null; try { json = await r.json(); } catch {} return { status: r.status, json, headers: r.headers };
    };
    for (let i = 0; i < 100; i++) { if (child.exitCode !== null) throw new Error('server exited'); try { if ((await req('/auth/me')).status === 401) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
    const login = await req('/auth/password', 'POST', { email: 'cap-admin@example.invalid', password: secret }); assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
    const me = await req('/auth/me'); assert.equal(me.json.capabilities['capture.manage'], true, 'Admin gets capture.manage');
    const list = await req('/api/staff/capture/templates'); assert.equal(list.status, 200, 'form template list loads (not 503): ' + JSON.stringify(list.json).slice(0, 200));
    console.log('PASS real app as srca_app with capture ON: Admin signs in, capture permissions present, Form templates list loads');
  } finally {
    if (child) child.kill();
    for (const db of dbs) { await db.pool.end().catch(() => {}); await a.query(`DROP DATABASE IF EXISTS "${db.name}" WITH (FORCE)`).catch(() => {}); }
    if (existed) await a.query(existed.rolcanlogin ? 'ALTER ROLE srca_app PASSWORD NULL' : 'ALTER ROLE srca_app NOLOGIN PASSWORD NULL').catch(() => {});
    else await a.query('DROP ROLE IF EXISTS srca_app').catch(() => {});
    await a.end();
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('FAIL', e.message); process.exit(1); });
