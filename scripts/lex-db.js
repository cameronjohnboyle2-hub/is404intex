// Builds disposable databases for the Lex RDS comparison. Never touches the configured application database.
// Lex's export (schema only, no grants) is loaded as-is; its runtime grants are reconstructed from the
// handoff's earlier 03-aws-permissions.sql (commit 5e27baa), which is the only script known to have created them.
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Pool } = require('pg');
const { connectionOptions } = require('../database/connection');

const ROOT = path.join(__dirname, '..');
// Set LEX_SCHEMA_FILE to the schema export you want to rehearse against (and LEX_APP_DIR to the deployed app folder, optional).
const LEX_SCHEMA = process.env.LEX_SCHEMA_FILE || '';
const HANDOFF = path.join(ROOT, 'database/aws-handoff');
const MIGRATIONS = path.join(ROOT, 'database/migrations');

// psql meta-commands (\restrict, \unrestrict) are not SQL; drop them.
const lexSql = () => fs.readFileSync(LEX_SCHEMA, 'utf8').split('\n').filter((l) => !l.startsWith('\\')).join('\n');
const oldGrants = () => execFileSync('git', ['show', '5e27baa:database/aws-handoff/03-aws-permissions.sql'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((l) => /^(GRANT|REVOKE) /.test(l)).join('\n')
  // The earlier script also locked down the database itself (inside a DO block), which the filter above skips.
  + `\nDO $$ BEGIN EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
     EXECUTE format('GRANT CONNECT ON DATABASE %I TO srca_app', current_database()); END $$;`;

async function admin() { return new Pool(connectionOptions({ target: 'local' })); }
async function createDb(adminPool, name) {
  await adminPool.query(`CREATE DATABASE "${name}"`);
  const url = new URL(connectionOptions({ target: 'local' }).connectionString); url.pathname = '/' + name;
  return { name, url, pool: new Pool({ connectionString: url.toString() }) };
}
const migration = (file) => fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
module.exports = { admin, createDb, lexSql, oldGrants, migration, HANDOFF, MIGRATIONS, ROOT, LEX_SCHEMA };
