// Proves 20261203_permanent_deletion.sql upgrades an EXISTING (pre-deletion) AWS-style database,
require('dotenv').config({ quiet: true });
// that the new 04-verify.sql then passes as the real srca_app login, and that the rollback works.
// Uses a disposable database and removes it (and the srca_app role) afterwards.
const { Pool } = require('pg');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { connectionOptions } = require('../database/connection');

const handoff = path.join(__dirname, '../database/aws-handoff');
const migrations = path.join(__dirname, '../database/migrations');
// The schema as it was before this feature (a5ba4e4~1: the commit just before the deletion feature).
const oldFile = (name) => execFileSync('git', ['show', `a5ba4e4~1:database/aws-handoff/${name}`], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });

async function main() {
  const options = connectionOptions({ target: 'local' });
  const admin = new Pool(options);
  const name = 'srca_delete_upgrade_' + Date.now();
  const secret = randomBytes(24).toString('hex');
  let db; let created = false; let roleCreated = false;
  try {
    assert.equal((await admin.query("SELECT 1 FROM pg_roles WHERE rolname='srca_app'")).rowCount, 0, 'Refuse to touch an existing srca_app role');
    await admin.query(`CREATE DATABASE "${name}"`); created = true;
    const owner = new URL(options.connectionString); owner.pathname = '/' + name;
    db = new Pool({ connectionString: owner.toString() });
    for (const file of ['01-schema.sql', '02-seed.sql', '03-aws-permissions.sql']) { await db.query(oldFile(file)); if (file.startsWith('03')) roleCreated = true; }
    assert.equal((await db.query("SELECT to_regclass('srca_demo.deletion_confirmation') AS t")).rows[0].t, null, 'starting point has no deletion tables');
    await db.query(`ALTER ROLE srca_app PASSWORD '${secret}'`);
    const app = new URL(owner); app.username = 'srca_app'; app.password = secret;
    const asApp = async (sql) => { const p = new Pool({ connectionString: app.toString() }); try { return await p.query(sql); } finally { await p.end(); } };

    const apply = (file) => db.query(fs.readFileSync(path.join(migrations, file), 'utf8'));
    await assert.rejects(() => asApp('DELETE FROM srca_demo.consent'), /permission denied/i, 'before: no DELETE right');
    await apply('20261203_permanent_deletion.sql');
    await apply('20261203_permanent_deletion.sql'); // safe to run twice
    await asApp(fs.readFileSync(path.join(handoff, '04-verify.sql'), 'utf8')); // NEW expectations, upgraded database
    await assert.rejects(() => asApp("DELETE FROM srca_demo.audit_log"), /permission denied/i, 'audit stays append-only');
    await assert.rejects(() => asApp("UPDATE srca_demo.audit_log SET action='x'"), /permission denied/i);
    console.log('PASS upgrade: migration (twice) gives the same privileges as a fresh install; new 04-verify passes as srca_app');

    // Upgraded database has the same two tables as a fresh install.
    const cols = async (client) => (await client.query("SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='srca_demo' AND table_name IN ('deleted_field_report','deletion_confirmation') ORDER BY 1,2")).rows;
    const fresh = `${name}_fresh`;
    await admin.query(`CREATE DATABASE "${fresh}"`);
    const freshUrl = new URL(owner); freshUrl.pathname = '/' + fresh;
    const freshDb = new Pool({ connectionString: freshUrl.toString() });
    try { await freshDb.query(fs.readFileSync(path.join(handoff, '01-schema.sql'), 'utf8')); assert.deepEqual(await cols(db), await cols(freshDb)); }
    finally { await freshDb.end(); await admin.query(`DROP DATABASE "${fresh}" WITH (FORCE)`); }
    console.log('PASS upgrade: migrated tables match the fresh-install tables');

    await db.query(fs.readFileSync(path.join(migrations, '20261203_permanent_deletion_rollback.sql'), 'utf8'));
    assert.equal((await db.query("SELECT to_regclass('srca_demo.deletion_confirmation') AS t")).rows[0].t, null);
    await assert.rejects(() => asApp('DELETE FROM srca_demo.consent'), /permission denied/i, 'rollback removes the DELETE right');
    await asApp(oldFile('04-verify.sql')); // the previous verification passes again
    console.log('PASS rollback: tables dropped, DELETE rights removed, previous 04-verify passes');
  } finally {
    if (db) await db.end();
    if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    if (roleCreated) await admin.query('DROP ROLE srca_app');
    await admin.end();
    console.log('Disposable database/role removed.');
  }
}
main().catch((error) => { console.error(error); process.exit(1); });
