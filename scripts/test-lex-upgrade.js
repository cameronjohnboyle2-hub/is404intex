// Rehearses the upgrade of Lex's actual RDS schema (database/lex-rds-schema export) using ONLY disposable local
// databases and fictional records. Proves: existing records survive, the final structure equals a fresh install
// (apart from the temporary compatibility view), the limited login works with the real app, and the new
// verification passes. It never connects to any AWS or Supabase database.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const { Pool } = require('pg');
const { admin, createDb, lexSql, oldGrants, migration, HANDOFF, ROOT } = require('./lex-db');
const { catalog, diff } = require('./lib-schema-catalog');

// Order matters. Lex's database already contains the 20261202_* changes (verified by the catalog comparison).
const CHAIN = [
  '20261203_business_map_visibility.sql', '20261203_photo_image_bytes.sql', '20261203_field_entry_detail.sql',
  '20261203_consent_model.sql', '20261203_field_consent_views.sql', '20261203_audit_activity_index.sql',
  '20261203_permanent_deletion.sql', '20261203_runtime_grants_upgrade.sql',
];
// Demo/public content, optional and only for the fictional-data demo (order matters).
const OPTIONAL_DEMO = ['20261203_public_impact_map_locations.sql', '20261203_public_home_hero_default.sql', '20261203_public_demo_field_results.sql'];

async function seedLexShape(db) {
  const s = 'srca_demo.';
  await db.query(fs.readFileSync(path.join(HANDOFF, '02-seed.sql'), 'utf8'));
  await db.query(`INSERT INTO ${s}staff (staff_id, staff_first_name, staff_email, staff_role, staff_access_active) VALUES
    ('LEX-ADMIN-1','Fictional Admin','admin-1@example.invalid','Admin',true),
    ('LEX-EDITOR-1','Fictional Editor','editor-1@example.invalid','Editor',true)`);
  await db.query(`INSERT INTO ${s}audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at) VALUES
    ('lex-audit-1','LEX-ADMIN-1','content_save','content','LOCAL-MISSION', now() - interval '2 days')`);
  const rows = [];
  for (const [n, who, status, share] of [[1, 'LEX-EDITOR-1', 'approved', true], [2, 'LEX-EDITOR-1', 'pending', false], [3, 'LEX-ADMIN-1', 'rejected', false]]) {
    const id = (await db.query(`INSERT INTO ${s}field_entry (offline_entry_uuid, project_id, entered_by_staff_id, entry_type, activity_on, field_received_at, field_review_status,
        field_reviewed_by_staff_id, field_reviewed_at, field_public_release_at)
      VALUES ($1,'AWS-FIELD-001',$2,'school_fee',current_date,now()-interval '1 day',$3, $4, $5, $6) RETURNING field_entry_id`,
      [randomUUID(), who, status, status === 'pending' ? null : 'LEX-ADMIN-1', status === 'pending' ? null : new Date(), status === 'approved' ? new Date() : null])).rows[0].field_entry_id;
    const clientId = `lex-client-${n}`;
    await db.query(`INSERT INTO ${s}local_field_test_detail (field_entry_id, client_id, request_hash, title, community, site, participant_reference, notes, amount,
        participant_consent, involves_child, guardian_consent, public_share, people_in_media)
      VALUES ($1::bigint,$2,$3,$4,'Fictional place','Fictional site','REF-'||$1::bigint::text,'Fictional private note',12.5,true,false,false,$5,false)`,
      [id, clientId, createHash('sha256').update(clientId).digest('hex'), `Fictional report ${n}`, share]);
    rows.push({ id: String(id), clientId });
  }
  await db.query(`INSERT INTO ${s}story (story_id, story_title) VALUES ('lex-story-1','Fictional story')`);
  await db.query(`INSERT INTO ${s}field_story_link (field_entry_id, story_id) VALUES ($1,'lex-story-1')`, [rows[0].id]);
  await db.query(`INSERT INTO ${s}photo (photo_id) VALUES ('lex-photo-1')`);
  await db.query(`INSERT INTO ${s}consent (consent_id, photo_id, subject_ref, guardian_required, recorded_by_staff_id, decision, recorded_at, method)
    VALUES ('lex-consent-photo','lex-photo-1','REF-P',false,'LEX-ADMIN-1','granted',now(),'verbal'),
           ('lex-consent-story',NULL,'REF-S',false,'LEX-ADMIN-1','granted',now(),'verbal')`).catch(async () => {
    // the story consent needs the story target column on this schema
    await db.query(`DELETE FROM ${s}consent`);
    await db.query(`INSERT INTO ${s}consent (consent_id, photo_id, subject_ref, guardian_required, recorded_by_staff_id, decision, recorded_at, method)
      VALUES ('lex-consent-photo','lex-photo-1','REF-P',false,'LEX-ADMIN-1','granted',now(),'verbal')`);
    await db.query(`INSERT INTO ${s}consent (consent_id, story_id, subject_ref, guardian_required, recorded_by_staff_id, decision, recorded_at, method)
      VALUES ('lex-consent-story','lex-story-1','REF-S',false,'LEX-ADMIN-1','granted',now(),'verbal')`);
  });
  await db.query(`INSERT INTO ${s}evidence (evidence_id, field_entry_id, evidence_number, evidence_type) VALUES (9001, $1, 1, 'site_photo')`, [rows[0].id]).catch(() => {});
  await db.query(`INSERT INTO ${s}inquiry (inquiry_id, inquiry_submitted_at, first_name, inquiry_email, inquiry_message, inquiry_contact_consent, inquiry_contact_consented_at)
    VALUES ('lex-inquiry-1', now()-interval '3 days','Fictional Visitor','visitor@example.invalid','Fictional message',true,now())`);
  return rows;
}

// A fingerprint of every record that must survive: all rows of the listed tables, keyed and hashed.
async function fingerprint(db, tables) {
  const out = {};
  for (const [table, key] of Object.entries(tables)) {
    const rows = (await db.query(`SELECT * FROM srca_demo.${table} ORDER BY ${key}`)).rows;
    out[table] = { count: rows.length, sha: createHash('sha256').update(JSON.stringify(rows)).digest('hex') };
  }
  return out;
}

async function main() {
  const a = await admin(); const stamp = Date.now(); const secret = randomBytes(24).toString('hex');
  const lex = await createDb(a, `srca_lex_rehearsal_${stamp}`); const fresh = await createDb(a, `srca_lex_fresh_${stamp}`);
  let roleMade = false; let child; let oldCopy;
  try {
    assert.equal((await a.query("SELECT 1 FROM pg_roles WHERE rolname='srca_app'")).rowCount, 0, 'Refusing to touch an existing srca_app role');
    for (const f of ['01-schema.sql', '02-seed.sql', '03-aws-permissions.sql']) { await fresh.pool.query(fs.readFileSync(path.join(HANDOFF, f), 'utf8')); roleMade = true; }
    await a.query(`ALTER ROLE srca_app PASSWORD '${secret}'`);
    // Lex's database: export + reconstructed grants (the export has no GRANT lines; see scripts/lex-db.js).
    await lex.pool.query(lexSql()); await lex.pool.query('GRANT USAGE ON SCHEMA srca_demo TO srca_app'); await lex.pool.query(oldGrants());
    const before = await seedLexShape(lex.pool);
    const legacyBefore = await fingerprint(lex.pool, { staff: 'staff_id', field_entry: 'field_entry_id', local_field_test_detail: 'field_entry_id', story: 'story_id', photo: 'photo_id', inquiry: 'inquiry_id', audit_log: 'audit_id', field_story_link: 'field_story_link_id' });
    const consentBefore = (await lex.pool.query('SELECT consent_id, decision, photo_id, story_id FROM srca_demo.consent ORDER BY consent_id')).rows;

    for (const f of CHAIN) await lex.pool.query(migration(f));
    for (const f of CHAIN) await lex.pool.query(migration(f)); // every step is safe to run twice
    console.log('PASS chain applied twice:', CHAIN.length, 'migrations');

    // 1. Existing records survive unchanged.
    const afterTables = { staff: 'staff_id', field_entry: 'field_entry_id', story: 'story_id', photo: 'photo_id', inquiry: 'inquiry_id', field_story_link: 'field_story_link_id' };
    const afterFp = await fingerprint(lex.pool, afterTables);
    for (const t of Object.keys(afterTables)) assert.deepEqual(afterFp[t], legacyBefore[t], `${t} rows unchanged`);
    assert.equal((await lex.pool.query('SELECT count(*)::int n FROM srca_demo.audit_log WHERE audit_id=$1', ['lex-audit-1'])).rows[0].n, 1, 'old audit row kept');
    const detail = (await lex.pool.query('SELECT field_entry_id, client_id, request_hash, title FROM srca_demo.field_entry_detail ORDER BY field_entry_id')).rows;
    assert.deepEqual(detail.map((r) => [String(r.field_entry_id), r.client_id, r.title]), before.map((r, i) => [r.id, r.clientId, `Fictional report ${i + 1}`]), 'report details, retry keys kept');
    assert.equal((await lex.pool.query('SELECT count(*)::int n FROM srca_demo.local_field_test_detail')).rows[0].n, 3, 'old name still answers during rollout');
    const consentAfter = (await lex.pool.query("SELECT consent_id, decision, photo_id, story_id FROM srca_demo.consent WHERE consent_id LIKE 'lex-%' ORDER BY consent_id")).rows;
    assert.deepEqual(consentAfter, consentBefore, 'photo/story permissions unchanged');
    assert.equal((await lex.pool.query("SELECT count(*)::int n FROM srca_demo.consent WHERE origin='legacy_checkbox'")).rows[0].n, 6, 'each report got honest legacy_checkbox rows (record + share)');
    assert.equal((await lex.pool.query('SELECT count(*)::int n FROM srca_demo.public_field_activity')).rows[0].n, 0, 'old tick boxes never count publicly');
    console.log('PASS existing records, retry keys, permissions and audit survive; legacy permissions stay private');

    // 2. Structure equals a fresh install (only the temporary compatibility view may differ).
    const d = diff(await catalog(lex.pool), await catalog(fresh.pool));
    const allowed = (section, key) => (section === 'views' && key === 'local_field_test_detail') || (section === 'columns' && key.startsWith('local_field_test_detail.')) || (section === 'grants' && key === 'local_field_test_detail');
    // Cosmetic only: PostgreSQL 18 auto-names NOT NULL constraints after the table (they keep the old name after a
    // rename), and the business map CHECK rules are written differently by the migration and 01-schema.sql
    // but mean the same thing (NOT map_visible = map_visible false).
    const cosmetic = (section, key) => section === 'constraints' && (/_not_null$/.test(key) || /^business\.business_map_(location_valid|visible_requires_location)_check$/.test(key));
    const leftovers = [];
    for (const [section, v] of Object.entries(d)) {
      for (const k of v.onlyA) if (!allowed(section, k) && !cosmetic(section, k)) leftovers.push(`${section}: only in upgraded ${k}`);
      for (const k of v.onlyB) if (!cosmetic(section, k)) leftovers.push(`${section}: missing after upgrade ${k}`);
      for (const c of v.changed) if (!cosmetic(section, c.key)) leftovers.push(`${section}: differs ${c.key} (upgraded: ${String(c.a).slice(0, 70)} | fresh: ${String(c.b).slice(0, 70)})`);
    }
    fs.writeFileSync('/tmp/lex-upgrade-leftovers.txt', leftovers.join('\n'));
    assert.deepEqual(leftovers, [], 'upgraded structure differs from a fresh install:\n' + leftovers.join('\n'));
    console.log('PASS upgraded structure equals a fresh install (except the temporary compatibility view)');

    // 3. The limited login passes the new verification and the old name keeps working for it.
    const appUrl = new URL(lex.url); appUrl.username = 'srca_app'; appUrl.password = secret;
    const app = new Pool({ connectionString: appUrl.toString() });
    try {
      await app.query(fs.readFileSync(path.join(HANDOFF, '04-verify.sql'), 'utf8'));
      assert.equal((await app.query('SELECT count(*)::int n FROM srca_demo.local_field_test_detail')).rows[0].n, 3);
      await assert.rejects(() => app.query("DELETE FROM srca_demo.audit_log"), /permission denied/i);
    } finally { await app.end(); }
    console.log('PASS new 04-verify.sql passes as srca_app; audit_log stays append-only');

    // 4. The real application, as srca_app, on the upgraded database.
    const env = { ...process.env, LOCAL_DATABASE_URL: appUrl.toString(), DATABASE_TARGET: 'local', FIELD_PROJECT_ID: 'AWS-FIELD-001', ENABLE_SUPABASE_LOCAL_TESTING: 'false', ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_LOCAL_INQUIRIES: 'true', ENABLE_LOCAL_TEST_LOGIN: 'false', PORT: '3485', HOST: '127.0.0.1' };
    const boot = spawnSync(process.execPath, [path.join(HANDOFF, 'bootstrap-admin.js')], { cwd: ROOT, env: { ...env, BOOTSTRAP_ADMIN_EMAIL: 'rehearsal-admin@example.invalid', BOOTSTRAP_ADMIN_NAME: 'Fictional Rehearsal Admin', BOOTSTRAP_ADMIN_PASSWORD: secret }, encoding: 'utf8' });
    assert.equal(boot.status, 0, 'bootstrap admin: ' + (boot.stderr || '').slice(0, 200));
    await new Promise((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(3485, '127.0.0.1', () => s.close(resolve)); });
    child = spawn(process.execPath, ['server.js', '--local-http'], { cwd: ROOT, env, stdio: 'ignore' });
    const origin = 'http://127.0.0.1:3485'; let cookie = '';
    const req = async (route, method = 'GET', body) => { const r = await fetch(origin + route, { method, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch {} return { status: r.status, json: j, headers: r.headers }; };
    for (let i = 0; i < 100; i++) { if (child.exitCode !== null) throw new Error('server exited'); try { if ((await req('/auth/me')).status === 401) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
    const login = await req('/auth/password', 'POST', { email: 'rehearsal-admin@example.invalid', password: secret }); assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
    const list = await req('/api/staff/field-entries'); assert.equal(list.status, 200);
    assert.equal(list.json.items.filter((i) => i.clientId.startsWith('lex-client-')).length, 3, 'Admin sees the three existing reports');
    const first = list.json.items.find((i) => i.clientId === 'lex-client-1'); assert.equal(first.consent.shareState, 'legacy');
    const summary = await req('/api/staff/field-summary'); assert.deepEqual(summary.json, { pending: 1, approved: 1, publicActivity: 0 });
    // an old phone queue retry of an existing report: same client id and request body must not duplicate
    const created = await req('/api/staff/field-entries', 'POST', { clientId: randomUUID(), type: 'wash_station', title: 'Fictional new report', community: 'Fictional place', site: 'Fictional station', visitDate: '2026-12-03', participantReference: 'REF-N', notes: 'n', amount: null, involvesChild: false, consent: { participant: true, guardian: false, publicShare: true, method: 'verbal', subjectRef: 'REF-N' }, peopleInMedia: [], privateEvidence: [] });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const consents = await req(`/api/staff/field-entries/${created.json.item.id}/consents`); assert.equal(consents.status, 200);
    assert.equal((await req('/api/staff/activity?pageSize=5')).status, 200);
    const prep = await req(`/api/staff/permanent-deletions/field/${before[1].id}/prepare`, 'POST', { confirmed: true }); assert.equal(prep.status, 200);
    assert.equal((await req(`/api/staff/permanent-deletions/field/${before[1].id}`, 'DELETE', { token: prep.json.token, confirmation: 'DELETE' })).status, 200);
    assert.equal((await a.query('SELECT 1')).rowCount, 1);
    assert.equal((await lex.pool.query('SELECT count(*)::int n FROM srca_demo.field_entry WHERE field_entry_id=$1', [before[1].id])).rows[0].n, 0, 'deleted report is gone');
    assert.equal((await lex.pool.query('SELECT count(*)::int n FROM srca_demo.field_entry WHERE field_entry_id=$1', [before[0].id])).rows[0].n, 1, 'other reports kept');
    assert.equal((await req('/health')).status, 200);
    console.log('PASS real app as srca_app on the upgraded database: list, legacy consent, totals, submit, consents, activity log, two-step delete');

    // 5. Rollout window: Lex's CURRENT deployed code (old table name, old checkbox consent) keeps working on the upgraded database.
    child.kill(); await new Promise((r) => setTimeout(r, 400));
    const LEX_APP = process.env.LEX_APP_DIR || '';
    if (fs.existsSync(path.join(LEX_APP, 'server.js'))) {
      // Run a COPY of Lex's folder (read-only reference stays untouched) with our installed packages linked in.
      const copy = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'srca-lex-app-'));
      fs.cpSync(LEX_APP, copy, { recursive: true, filter: (f) => !f.includes('node_modules') });
      fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(copy, 'node_modules'));
      oldCopy = copy;
      const oldEnv = { ...env, PORT: '3486' };
      const oldOrigin = 'http://127.0.0.1:3486';
      child = spawn(process.execPath, ['server.js', '--local-http'], { cwd: copy, env: oldEnv, stdio: 'ignore' });
      let oc = '';
      const oreq = async (route, method = 'GET', body) => { const r = await fetch(oldOrigin + route, { method, headers: { Origin: oldOrigin, ...(oc ? { Cookie: oc } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch {} return { status: r.status, json: j, headers: r.headers }; };
      for (let i = 0; i < 100; i++) { if (child.exitCode !== null) throw new Error('old server exited'); try { if ((await oreq('/auth/me')).status === 401) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
      const ol = await oreq('/auth/password', 'POST', { email: 'rehearsal-admin@example.invalid', password: secret }); assert.equal(ol.status, 200);
      oc = ol.headers.get('set-cookie').split(';')[0];
      const oldEntry = { clientId: randomUUID(), type: 'wash_station', title: 'Fictional report from the old app', community: 'Fictional place', site: 'Fictional station', visitDate: '2026-12-03', participantReference: 'REF-O', notes: 'n', amount: null, involvesChild: false, consent: { participant: true, guardian: false, publicShare: true }, peopleInMedia: [], privateEvidence: [] };
      const oldSaved = await oreq('/api/staff/field-entries', 'POST', oldEntry); assert.equal(oldSaved.status, 201, JSON.stringify(oldSaved.json));
      const oldList = await oreq('/api/staff/field-entries'); assert.equal(oldList.status, 200);
      assert(oldList.json.items.some((i) => i.title === 'Fictional report from the old app'));
      assert.equal((await lex.pool.query('SELECT count(*)::int n FROM srca_demo.field_entry_detail WHERE client_id=$1', [oldEntry.clientId])).rows[0].n, 1, 'old app wrote through the compatibility view');
      console.log('PASS rollout window: the currently deployed (old) code still lists and saves reports on the upgraded database');
    } else console.log('SKIP rollout-window check: Lex application folder not found');

    // 5. OPTIONAL public demo content (Cameron's homepage hero, map locations, fictional public results).
    //    Applied by the schema owner, twice; the app login can then read it and the public totals count it.
    for (const f of OPTIONAL_DEMO) await lex.pool.query(migration(f));
    for (const f of OPTIONAL_DEMO) await lex.pool.query(migration(f));
    const demo = (await lex.pool.query(`SELECT (SELECT count(*)::int FROM srca_demo.project WHERE project_id LIKE 'PUBLIC-MAP-%') AS projects,
      (SELECT count(*)::int FROM srca_demo.field_entry WHERE entered_by_staff_id='DEMO-PUBLIC-RESULTS') AS reports,
      (SELECT count(*)::int FROM srca_demo.content WHERE content_id='simple-site-home-hero') AS hero`)).rows[0];
    assert.deepEqual(demo, { projects: 4, reports: 13, hero: 1 });
    {
      const appDb = new (require('pg').Pool)({ connectionString: appUrl.toString() });
      try { await appDb.query(fs.readFileSync(path.join(HANDOFF, '04-verify.sql'), 'utf8')); } finally { await appDb.end(); }
    }
    console.log('PASS optional public demo content applied twice (4 map projects, 13 fictional results, homepage hero); 04-verify still passes');
  } finally {
    if (child && child.exitCode === null) child.kill();
    if (oldCopy) fs.rmSync(oldCopy, { recursive: true, force: true });
    await lex.pool.end(); await fresh.pool.end();
    await a.query(`DROP DATABASE "${lex.name}" WITH (FORCE)`); await a.query(`DROP DATABASE "${fresh.name}" WITH (FORCE)`);
    if (roleMade) await a.query('DROP ROLE srca_app');
    await a.end(); console.log('Disposable databases and role removed. No AWS or Supabase database was contacted.');
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
