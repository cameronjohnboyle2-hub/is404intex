// IS 403: Orchestrator-only setup for capture schema and fictional templates on a disposable loopback PostgreSQL fixture.
// Validates local loopback connection via database/connection.js before executing any DDL or seed writes.
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { connectionOptions } = require('../database/connection');
const { starterSeedDefinitions } = require('../capture-validation');

function validatedLocalPool() {
  const prevUrl = process.env.LOCAL_DATABASE_URL;
  if (process.env.LOCAL_MIGRATION_URL) {
    process.env.LOCAL_DATABASE_URL = process.env.LOCAL_MIGRATION_URL;
  }
  try {
    const opts = connectionOptions({ target: 'local', localOnly: true });
    return new Pool(opts);
  } finally {
    process.env.LOCAL_DATABASE_URL = prevUrl;
  }
}

async function main() {
  const pool = validatedLocalPool();
  const migrationPath = path.join(__dirname, '..', 'database', 'migrations', '20261202_adaptive_field_capture.sql');
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  const client = await pool.connect();

  try {
    await client.query(migrationSql);

    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");

    const staffRes = await client.query(`
      SELECT staff_id FROM srca_demo.staff
      WHERE staff_access_active = true
      ORDER BY CASE WHEN lower(trim(staff_role)) = 'admin' THEN 0 ELSE 1 END, staff_id
      LIMIT 1
    `);
    if (!staffRes.rowCount) {
      throw new Error('At least one active local staff record is required to seed starter capture templates.');
    }
    const actorId = staffRes.rows[0].staff_id;

    let seededTemplates = 0;
    for (const tpl of starterSeedDefinitions()) {
      const insTpl = await client.query(`
        INSERT INTO srca_demo.capture_template (id, slug, created_by)
        VALUES ($1, $2, $3)
        ON CONFLICT (slug) DO NOTHING
        RETURNING id
      `, [tpl.id, tpl.slug, actorId]);

      const tplRow = insTpl.rows[0] || (await client.query(
        'SELECT id FROM srca_demo.capture_template WHERE slug = $1',
        [tpl.slug],
      )).rows[0];

      const insVer = await client.query(`
        INSERT INTO srca_demo.capture_template_version
          (id, template_id, version_no, state, revision, title, fields, created_by, published_at, published_by)
        VALUES ($1, $2, 1, 'published', 1, $3, $4::jsonb, $5, now(), $5)
        ON CONFLICT (template_id, version_no) DO NOTHING
      `, [tpl.versionId, tplRow.id, tpl.title, JSON.stringify(tpl.fields), actorId]);

      if (insVer.rowCount) seededTemplates += 1;
    }

    await client.query('COMMIT');
    console.log(`Adaptive capture schema applied; starter published versions added: ${seededTemplates}.`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Adaptive capture setup failed:', error.message || error.code || 'SETUP_FAILED');
  process.exitCode = 1;
});
