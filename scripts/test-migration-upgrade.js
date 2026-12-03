// Upgrade proof on NEW disposable local databases (never the configured app database):
//   old schema (as committed before this work) + fictional legacy rows
//   -> run the migrations -> rows, retry keys and constraints preserved, legacy consent labeled honestly,
//   -> run twice (safe), refuse an occupied destination, roll back, and match the fresh-install schema.
// Usage: node scripts/test-migration-upgrade.js
require('dotenv').config({ quiet: true });
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { connectionOptions } = require('../database/connection');

const root = path.join(__dirname, '..');
const migrations = ['20261203_field_entry_detail.sql', '20261203_consent_model.sql', '20261203_field_consent_views.sql', '20261203_audit_activity_index.sql'];
const read = (file) => fs.readFile(path.join(root, 'database/migrations', file), 'utf8');
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
// The schema as it was before this work, taken from git history (the committed copy before the rename).
const oldSchema = () => execFileSync('git', ['show', 'ee688a5:database/aws-handoff/01-schema.sql'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

async function structure(db) {
  const columns = await db.query(`SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='srca_demo' AND table_name IN ('field_entry_detail','consent') ORDER BY 1,2`);
  const constraints = await db.query(`SELECT c.relname, regexp_replace(pg_get_constraintdef(con.oid,true),'\\s+',' ','g') AS def FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='srca_demo' AND c.relname IN ('field_entry_detail','consent') ORDER BY 1,2`);
  return JSON.stringify([columns.rows, constraints.rows.map(row => row.def).sort()]);
}

async function main() {
  const options = connectionOptions({ target: 'local' });
  const id = randomUUID().replaceAll('-', '');
  const names = [`srca_upgrade_old_${id}`, `srca_upgrade_fresh_${id}`, `srca_upgrade_busy_${id}`];
  const admin = new Pool(options); const pools = []; const created = [];
  try {
    for (const name of names) {
      await admin.query(`CREATE DATABASE ${quote(name)} TEMPLATE template0`); created.push(name);
      const uri = new URL(options.connectionString); uri.pathname = '/' + name;
      pools.push(new Pool({ ...options, connectionString: uri.toString() }));
    }
    const [db, fresh, busy] = pools;
    const aws = path.join(root, 'database/aws-handoff');
    await db.query(oldSchema()); await db.query(await fs.readFile(path.join(aws, '02-seed.sql'), 'utf8'));
    await busy.query(oldSchema()); await busy.query(await fs.readFile(path.join(aws, '02-seed.sql'), 'utf8'));
    await fresh.query(await fs.readFile(path.join(aws, '01-schema.sql'), 'utf8'));

    // Fictional legacy rows: (share yes), (child + guardian + share), (share no).
    const staff = (await db.query("INSERT INTO srca_demo.staff(staff_first_name,staff_email,staff_role) VALUES('Fictional upgrade','upgrade@example.invalid','Editor') RETURNING staff_id")).rows[0].staff_id;
    const rows = [[false, false, true], [true, true, true], [false, false, false]];
    const clientIds = [];
    for (const [index, [child, guardian, share]] of rows.entries()) {
      const entry = (await db.query("INSERT INTO srca_demo.field_entry(offline_entry_uuid,project_id,entered_by_staff_id,entry_type,activity_on,field_received_at,field_review_status,field_reviewed_at,field_public_release_at) VALUES(gen_random_uuid(),'AWS-FIELD-001',$1,'school_fee',current_date,'2026-12-01T10:00:00Z','approved',now(),now()) RETURNING field_entry_id", [staff])).rows[0].field_entry_id;
      const clientId = `upgrade-client-${index}-${id}`; clientIds.push(clientId);
      await db.query("INSERT INTO srca_demo.local_field_test_detail(field_entry_id,client_id,request_hash,title,community,site,participant_consent,involves_child,guardian_consent,public_share,people_in_media) VALUES($1,$2,$3,'Upgrade','Fictional','Fictional',true,$4,$5,$6,false)", [entry, clientId, `hash-${index}`, child, guardian, share]);
    }
    const before = (await db.query('SELECT field_entry_id, client_id, request_hash, title FROM srca_demo.local_field_test_detail ORDER BY field_entry_id')).rows;
    assert.equal(before.length, 3);

    // A destination that already exists as a different table must stop the migration without changing anything.
    await busy.query('CREATE TABLE srca_demo.field_entry_detail (x int)');
    await assert.rejects(busy.query(await read(migrations[0])), /Both local_field_test_detail and field_entry_detail are tables/);
    assert.equal((await busy.query("SELECT to_regclass('srca_demo.local_field_test_detail')::text AS t")).rows[0].t, 'srca_demo.local_field_test_detail', 'busy destination left the old table alone');
    console.log('PASS: occupied destination is refused and nothing changes.');

    for (const file of migrations) await db.query(await read(file));
    for (const file of migrations) await db.query(await read(file)); // second run must be safe
    const after = (await db.query('SELECT field_entry_id, client_id, request_hash, title FROM srca_demo.field_entry_detail ORDER BY field_entry_id')).rows;
    assert.deepEqual(after, before, 'every row, client ID and request hash is preserved');
    assert.equal((await db.query('SELECT count(*)::int n FROM srca_demo.field_entry_detail')).rows[0].n, 3, 'no duplicated operational data');
    // Old code still works during a rolling deploy through the temporary compatibility view, writing to the one real table.
    await db.query("INSERT INTO srca_demo.field_entry(offline_entry_uuid,project_id,entered_by_staff_id,entry_type,activity_on,field_received_at,field_review_status) VALUES(gen_random_uuid(),'AWS-FIELD-001',$1,'school_fee',current_date,now(),'pending')", [staff]);
    const extra = (await db.query('SELECT max(field_entry_id) AS id FROM srca_demo.field_entry')).rows[0].id;
    await db.query("INSERT INTO srca_demo.local_field_test_detail(field_entry_id,client_id,request_hash,title,community,site,participant_consent,involves_child,guardian_consent,public_share,people_in_media) VALUES($1,'compat-client','h','Compat','F','F',true,false,false,false,false)", [extra]);
    assert.equal((await db.query("SELECT count(*)::int n FROM srca_demo.field_entry_detail WHERE client_id='compat-client'")).rows[0].n, 1);
    await db.query('DELETE FROM srca_demo.field_entry_detail WHERE client_id=$1', ['compat-client']); await db.query('DELETE FROM srca_demo.field_entry WHERE field_entry_id=$1', [extra]);
    console.log('PASS: rename keeps all rows and retry keys; safe to run twice; old-name compatibility view works.');

    // Legacy checkboxes became honest historical rows: nothing invented, nothing public.
    const legacy = (await db.query("SELECT purpose, origin, decision, subject_ref, guardian_ref, method, recorded_by_staff_id FROM srca_demo.consent WHERE field_entry_id IS NOT NULL ORDER BY field_entry_id, purpose")).rows;
    assert.equal(legacy.length, 6);
    assert(legacy.every(row => row.origin === 'legacy_checkbox' && row.subject_ref === null && row.guardian_ref === null && row.method === 'legacy checkbox' && row.recorded_by_staff_id === staff));
    assert.equal((await db.query('SELECT count(*)::int n FROM srca_demo.public_field_activity')).rows[0].n, 0, 'legacy attestations do not count publicly');
    assert.equal((await db.query("SELECT count(*)::int n FROM srca_demo.field_entry_consent_status WHERE record_state='legacy'")).rows[0].n, 3, 'legacy records stay valid and private');
    console.log('PASS: legacy checkboxes migrated as labeled historical attestations; public count is 0 until real consent is recorded.');

    // The migrated schema matches the fresh-install schema for the changed tables.
    assert.equal(await structure(db), await structure(fresh), 'migrated and fresh schemas differ');
    console.log('PASS: migrated schema matches 01-schema.sql for field_entry_detail and consent.');

    // Rollback restores the old shape and keeps the data. (Views first, then consent, then the rename.)
    for (const file of ['20261203_field_consent_views_rollback.sql', '20261203_consent_model_rollback.sql', '20261203_field_entry_detail_rollback.sql']) await db.query(await read(file));
    assert.deepEqual((await db.query('SELECT field_entry_id, client_id, request_hash, title FROM srca_demo.local_field_test_detail ORDER BY field_entry_id')).rows, before);
    assert.equal((await db.query("SELECT to_regclass('srca_demo.field_entry_detail')::text AS t")).rows[0].t, null);
    for (const file of migrations) await db.query(await read(file)); // and forward again
    assert.equal((await db.query('SELECT count(*)::int n FROM srca_demo.field_entry_detail')).rows[0].n, 3);
    console.log('PASS: rollback restores the old table name with data intact; migrating forward again works.');
  } finally {
    await Promise.allSettled(pools.map(pool => pool.end()));
    for (const name of created) await admin.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`);
    await admin.end();
    console.log('Cleanup complete: disposable databases removed.');
  }
}
main().catch(error => { console.error('Upgrade proof failed:', error.message); process.exit(1); });
