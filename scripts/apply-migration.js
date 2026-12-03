// Apply one SQL migration file to a target database: node scripts/apply-migration.js local|supabase <file>
// Runs as the configured owner connection. Migration files manage their own BEGIN/COMMIT.
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const { createPool } = require('../database/connection');

(async () => {
  const [target, file] = process.argv.slice(2);
  if (!['local', 'supabase'].includes(target) || !file) {
    console.error('Usage: node scripts/apply-migration.js local|supabase <file.sql>');
    process.exit(2);
  }
  const pool = createPool(target === 'supabase' ? { target: 'supabase' } : { target: 'local', localOnly: true });
  try {
    await pool.query(fs.readFileSync(file, 'utf8'));
    console.log(`Applied ${file} to ${target}.`);
  } finally { await pool.end(); }
})().catch(error => { console.error('Migration failed:', error.message); process.exit(1); });
