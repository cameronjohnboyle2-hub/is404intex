// The database diagnostic uses Node.js and PostgreSQL read-only snapshots to compare schema structure without modifying application records.
// Read-only catalog comparison: no application rows, migrations or credentials are printed.
require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });
const { createPool } = require('../database/connection');

const schemaQueries = {
  tables: `
    SELECT c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'srca_demo' AND c.relkind IN ('r', 'p') ORDER BY 1
  `,
  columns: `
    SELECT table_name, column_name, ordinal_position, data_type, udt_name,
      is_nullable, column_default, character_maximum_length, numeric_precision,
      numeric_scale, is_identity, identity_generation, is_generated, generation_expression
    FROM information_schema.columns WHERE table_schema = 'srca_demo'
    ORDER BY table_name, ordinal_position
  `,
  constraints: `
    SELECT c.relname, con.contype, pg_get_constraintdef(con.oid, true) AS definition
    FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'srca_demo' ORDER BY 1, 2, 3
  `,
  indexes: `
    SELECT tablename, indexdef FROM pg_indexes
    WHERE schemaname = 'srca_demo' ORDER BY 1, 2
  `,
  policies: `
    SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies WHERE schemaname = 'srca_demo' ORDER BY 1, 2
  `,
  sequences: `
    SELECT sequencename, data_type::text, start_value, min_value, max_value, increment_by, cycle, cache_size
    FROM pg_sequences WHERE schemaname = 'srca_demo' ORDER BY 1
  `,
  views: `
    SELECT c.relname, c.relkind, pg_get_viewdef(c.oid, true) AS definition
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'srca_demo' AND c.relkind IN ('v', 'm') ORDER BY 1
  `,
  functions: `
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
      pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'srca_demo' AND p.prokind IN ('f', 'p') ORDER BY 1, 2
  `,
  triggers: `
    SELECT c.relname, t.tgname, t.tgenabled, pg_get_triggerdef(t.oid, true) AS definition
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'srca_demo' AND NOT t.tgisinternal ORDER BY 1, 2
  `,
  relationGrants: `
    SELECT c.relname, c.relkind, pg_get_userbyid(a.grantor) AS grantor,
      CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
      a.privilege_type, a.is_grantable
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,
      acldefault(CASE WHEN c.relkind = 'S' THEN 'S'::"char" ELSE 'r'::"char" END, c.relowner))) a
    WHERE n.nspname = 'srca_demo' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    ORDER BY 1, 2, 3, 4, 5, 6
  `,
  columnGrants: `
    SELECT c.relname, attribute.attname, pg_get_userbyid(a.grantor) AS grantor,
      CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
      a.privilege_type, a.is_grantable
    FROM pg_attribute attribute JOIN pg_class c ON c.oid = attribute.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(attribute.attacl) a
    WHERE n.nspname = 'srca_demo' AND attribute.attnum > 0 AND NOT attribute.attisdropped
    ORDER BY 1, 2, 3, 4, 5, 6
  `,
  schemaGrants: `
    SELECT n.nspname, pg_get_userbyid(a.grantor) AS grantor,
      CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
      a.privilege_type, a.is_grantable
    FROM pg_namespace n
    CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) a
    WHERE n.nspname = 'srca_demo' ORDER BY 1, 2, 3, 4, 5
  `,
  functionGrants: `
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
      pg_get_userbyid(a.grantor) AS grantor,
      CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
      a.privilege_type, a.is_grantable
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
    WHERE n.nspname = 'srca_demo' ORDER BY 1, 2, 3, 4, 5, 6
  `,
  defaultGrants: `
    SELECT pg_get_userbyid(d.defaclrole) AS owner, d.defaclobjtype,
      pg_get_userbyid(a.grantor) AS grantor,
      CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
      a.privilege_type, a.is_grantable
    FROM pg_default_acl d JOIN pg_namespace n ON n.oid = d.defaclnamespace
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE n.nspname = 'srca_demo' ORDER BY 1, 2, 3, 4, 5, 6
  `,
};

// Read a consistent, read-only PostgreSQL schema snapshot and release the connection after inspection.
async function snapshot(target) {
  const pool = createPool({ target });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const version = (await client.query('SELECT version()')).rows[0].version;
    const schema = {};
    for (const [name, sql] of Object.entries(schemaQueries)) {
      schema[name] = (await client.query(sql)).rows;
    }
    return { version, schema };
  } finally {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
    await pool.end();
  }
}

// Compare local and remote schema snapshots and return their structural differences.
function differences(local, remote) {
  const result = [];
  for (const category of Object.keys(schemaQueries)) {
    const localRows = local[category].map(row => JSON.stringify(row));
    const remoteRows = remote[category].map(row => JSON.stringify(row));
    const localSet = new Set(localRows);
    const remoteSet = new Set(remoteRows);
    const onlyLocal = localRows.filter(row => !remoteSet.has(row)).map(row => JSON.parse(row));
    const onlySupabase = remoteRows.filter(row => !localSet.has(row)).map(row => JSON.parse(row));
    if (onlyLocal.length || onlySupabase.length) result.push({ category, onlyLocal, onlySupabase });
  }
  return result;
}

// Compare the local schema with the configured hosted test schema and report structural differences without changing records.
async function main() {
  const local = await snapshot('local');
  console.log('Local engine:', local.version);
  console.log('Local tables:', local.schema.tables.map(table => table.relname).join(', '));
  if (!process.env.SUPABASE_DATABASE_URL) {
    console.log('Live comparison unavailable: configure SUPABASE_DATABASE_URL in the ignored server .env.');
    return 2;
  }
  const remote = await snapshot('supabase');
  console.log('Supabase engine:', remote.version);
  const changes = differences(local.schema, remote.schema);
  for (const change of changes) console.log(JSON.stringify(change, null, 2));
  console.log(changes.length ? 'Schema differences found. Review migrations before applying changes.' : 'Compared schema structures match.');
  return changes.length ? 1 : 0;
}

if (require.main === module) {
  main().then(code => { process.exitCode = code; }).catch(error => {
    // Driver/configuration errors can include connection details; print only safe codes.
    console.error('Database check failed:', /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'Connection or configuration error');
    process.exitCode = 2;
  });
}
module.exports = { schemaQueries, snapshot, differences };
