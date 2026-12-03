// The database maintenance utility uses Node.js and PostgreSQL to apply workflow support in a transaction and compare schema compatibility. Run only with team coordination.
// One additive migration. Without --apply, every change is rolled back.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPool } = require('../database/connection');
const { schemaQueries, snapshot } = require('./check-database-schema');

const addedTables = [
  'local_field_test_detail',
  'local_media_review',
  'local_notification_outbox',
];
const apply = process.argv.includes('--apply');

// Read schema metadata through the supplied PostgreSQL client without application record values.
async function readSchema(client) {
  const schema = {};
  for (const [name, query] of Object.entries(schemaQueries)) {
    schema[name] = (await client.query(query)).rows;
  }
  return schema;
}

// PostgreSQL 18 catalogs NOT NULL separately; PostgreSQL 17 does not.
// Exclude engine-specific not-null constraint entries before comparing PostgreSQL versions.
function comparableConstraints(rows) {
  return rows.filter(row => row.contype !== 'n');
}

// Apply the support migration in a transaction, compare schema compatibility and roll back if verification fails.
async function main() {
  const local = (await snapshot('local')).schema;
  const pool = createPool({ target: 'supabase' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    const before = await readSchema(client);
    const existingTables = before.tables.map(table => table.relname);
    assert.equal(existingTables.length, 22, 'Unexpected existing schema; review before migrating.');
    for (const name of addedTables) {
      assert(!existingTables.includes(name), 'Support table already exists; do not rerun this migration.');
    }
    assert(before.tables.every(table => table.relrowsecurity), 'Existing RLS must be enabled.');

    // Save catalog definitions only, never application rows or credentials.
    const backup = path.join(__dirname, '..', '.local-backups', `supabase-schema-${Date.now()}.json`);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.writeFileSync(backup, JSON.stringify(before, null, 2), { mode: 0o600 });
    const migration = path.join(__dirname, '..', 'database', 'migrations', '20261202_add_workflow_support.sql');
    await client.query(fs.readFileSync(migration, 'utf8'));
    const after = await readSchema(client);

    // Verify all application structures now match local, except intentional RLS/grants.
    for (const category of ['columns', 'indexes', 'sequences', 'views', 'functions', 'triggers']) {
      assert.deepEqual(after[category], local[category], `${category} differ from the reviewed local schema.`);
    }
    assert.deepEqual(comparableConstraints(after.constraints), comparableConstraints(local.constraints));
    assert.equal(after.tables.length, 25);
    assert(after.tables.every(table => table.relrowsecurity), 'RLS must remain enabled on all tables.');

    // The original tables, policies and permissions must remain unchanged.
    assert.deepEqual(after.tables.filter(table => existingTables.includes(table.relname)), before.tables);
    assert.deepEqual(after.relationGrants.filter(grant => !addedTables.includes(grant.relname)), before.relationGrants);
    for (const category of ['policies', 'columnGrants', 'schemaGrants', 'functionGrants', 'defaultGrants']) {
      assert.deepEqual(after[category], before[category], `Existing ${category} changed.`);
    }
    const expected = {
      local_field_test_detail: ['INSERT', 'SELECT'],
      local_media_review: ['INSERT', 'SELECT', 'UPDATE'],
      local_notification_outbox: ['INSERT', 'SELECT'],
    };
    for (const table of addedTables) {
      const grants = after.relationGrants.filter(grant => grant.relname === table);
      assert(!grants.some(grant => ['PUBLIC', 'anon', 'authenticated'].includes(grant.grantee)));
      const serverGrants = grants.filter(grant => grant.grantee === 'service_role');
      assert.deepEqual(serverGrants.map(grant => grant.privilege_type).sort(), expected[table]);
    }

    // Exercise the effective roles, rather than relying only on ACL inspection.
    await client.query('SAVEPOINT role_checks');
    await client.query('SET LOCAL ROLE service_role');
    for (const table of addedTables) {
      await client.query(`SELECT * FROM srca_demo.${table} LIMIT 0`);
    }
    await client.query('ROLLBACK TO SAVEPOINT role_checks');
    for (const role of ['anon', 'authenticated']) {
      for (const table of addedTables) {
        await client.query('SAVEPOINT denied_access');
        await client.query(`SET LOCAL ROLE ${role}`);
        let denied = false;
        try { await client.query(`SELECT * FROM srca_demo.${table} LIMIT 0`); }
        catch (error) { if (error.code !== '42501') throw error; denied = true; }
        await client.query('ROLLBACK TO SAVEPOINT denied_access');
        assert(denied, 'Browser roles must not access private workflow tables.');
      }
    }
    // No application-row INSERT, UPDATE or DELETE is part of this migration.
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    console.log(apply ? 'Applied: three support tables, verified structures, RLS and role access.' : 'Dry run passed: structures and role access verified; all DDL rolled back.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  // Database errors can contain private connection details. Print a safe code only.
  console.error('Migration failed; transaction rolled back:', error.code || 'VALIDATION_FAILED');
  process.exitCode = 1;
});
