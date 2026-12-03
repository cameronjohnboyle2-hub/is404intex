// Restore proof using two NEW local databases. Never dumps/restores the configured app DB.
require('dotenv').config({ quiet: true });
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const { Pool } = require('pg');
const { connectionOptions } = require('../database/connection');
const manifest = require('../database/aws-handoff/manifest.json');

const metadataQueries = {
  tables: `SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='srca_demo' AND c.relkind IN ('r','p') ORDER BY 1`,
  columns: `SELECT table_name,column_name,ordinal_position,data_type,udt_name,is_nullable,column_default,character_maximum_length,numeric_precision,numeric_scale,is_identity,identity_generation,is_generated,generation_expression FROM information_schema.columns WHERE table_schema='srca_demo' ORDER BY 1,3`,
  constraints: `SELECT c.relname,con.conname,con.contype,pg_get_constraintdef(con.oid,true) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='srca_demo' ORDER BY 1,2`,
  indexes: `SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='srca_demo' ORDER BY 1,2`,
  sequences: `SELECT sequencename,data_type::text,start_value,min_value,max_value,increment_by,cycle,cache_size FROM pg_sequences WHERE schemaname='srca_demo' ORDER BY 1`,
};
const quote = value => '"' + value.replaceAll('"', '""') + '"';
async function tool(name) {
  if (process.env.PG_BIN) return path.join(process.env.PG_BIN, name);
  const bundled = path.join('/Applications/Postgres.app/Contents/Versions/latest/bin', name);
  try { await fs.access(bundled); return bundled; } catch { return name; }
}
async function runTool(name, args, connection) {
  const url = new URL(connection);
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('PG')));
  const env = { ...inherited, PGHOST: url.hostname.replace(/^\[|\]$/g, ''), PGPORT: url.port || '5432',
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password), PGCONNECT_TIMEOUT: '10', PGPASSFILE: '/dev/null',
    };
  if (!env.PGUSER) delete env.PGUSER;
  delete env.PGHOSTADDR;
  // All target connection parameters come from the validated local URI, not inherited PG vars.
  env.PGSSLMODE = url.searchParams.get('sslmode') || 'prefer';
  await new Promise((resolve, reject) => {
    const child = spawn(name, args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let diagnostics = '';
    child.stderr.on('data', chunk => { if (diagnostics.length < 16384) diagnostics += chunk.toString(); });
    const timer = setTimeout(() => child.kill('SIGKILL'), 120000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      const category = /definition of service|service.*not found/i.test(diagnostics) ? 'TOOL_SERVICE_CONFIGURATION'
        : /ssl|certificate/i.test(diagnostics) ? 'TOOL_TLS_FAILED'
        : /invalid.*option|unrecognized.*option/i.test(diagnostics) ? 'TOOL_OPTIONS_FAILED'
        : /version mismatch/i.test(diagnostics) ? 'TOOL_VERSION_MISMATCH'
        : /password authentication failed|no password supplied/i.test(diagnostics) ? 'TOOL_AUTHENTICATION_FAILED'
        : /could not connect|connection.*failed/i.test(diagnostics) ? 'TOOL_CONNECTION_FAILED'
        : /permission denied/i.test(diagnostics) ? 'TOOL_PERMISSION_DENIED' : 'ARCHIVE_TOOL_FAILED';
      reject(Object.assign(new Error('PostgreSQL archive tool failed'), { code: category }));
    });
  });
}
async function snapshot(db) {
  const result = { metadata: {}, rows: {}, sequenceState: {} };
  for (const [key, sql] of Object.entries(metadataQueries)) result.metadata[key] = (await db.query(sql)).rows;
  assert.deepEqual(result.metadata.tables.map(row => row.relname).sort(), [...manifest.tables].sort());
  for (const table of manifest.tables) {
    const rows = (await db.query(`SELECT to_jsonb(t)::text AS row FROM srca_demo.${quote(table)} t ORDER BY to_jsonb(t)::text COLLATE "C"`)).rows;
    result.rows[table] = { count: rows.length, hash: createHash('sha256').update(JSON.stringify(rows.map(row => row.row))).digest('hex') };
  }
  for (const sequence of result.metadata.sequences) {
    result.sequenceState[sequence.sequencename] = (await db.query(`SELECT last_value::text,is_called FROM srca_demo.${quote(sequence.sequencename)}`)).rows[0];
  }
  return result;
}
async function main() {
  const options = connectionOptions({ target: 'local' });
  const id = randomUUID().replaceAll('-', '');
  const names = [`srca_restore_source_${id}`, `srca_restore_target_${id}`];
  const configuredName = decodeURIComponent(new URL(options.connectionString).pathname.slice(1));
  assert(names.every(name => name !== configuredName && /^srca_restore_(source|target)_[a-f0-9]{32}$/.test(name)));
  const admin = new Pool(options);
  const databases = [];
  const created = [];
  let temporary;
  let stage = 'create disposable databases';
  try {
    for (const name of names) {
      await admin.query(`CREATE DATABASE ${quote(name)} TEMPLATE template0`);
      created.push(name);
      const uri = new URL(options.connectionString); uri.pathname = '/' + name;
      databases.push({ uri: uri.toString(), db: new Pool({ ...options, connectionString: uri.toString() }) });
    }
    const source = databases[0].db; const target = databases[1].db;
    stage = 'install schema and fictional fixtures';
    for (const file of ['01-schema.sql', '02-seed.sql']) await source.query(await fs.readFile(path.join(__dirname, '../database/aws-handoff', file), 'utf8'));
    const staff = (await source.query("INSERT INTO srca_demo.staff(staff_first_name,staff_email,staff_role) VALUES('Fictional restore proof','restore-proof@example.invalid','Admin') RETURNING staff_id")).rows[0].staff_id;
    await source.query("INSERT INTO srca_demo.inquiry(inquiry_id,inquiry_submitted_at,first_name,inquiry_email,inquiry_message) VALUES('RESTORE-PROOF',now(),'Fictional restore proof','restore-proof@example.invalid','Fictional backup validation only')");
    const field = (await source.query("INSERT INTO srca_demo.field_entry(offline_entry_uuid,project_id,entered_by_staff_id,entry_type,activity_on,field_received_at,field_review_status) VALUES($1,'AWS-FIELD-001',$2,'school_fee',current_date,now(),'pending') RETURNING field_entry_id", [randomUUID(), staff])).rows[0].field_entry_id;
    await source.query("INSERT INTO srca_demo.field_entry_detail(field_entry_id,client_id,request_hash,title,community,site,participant_consent,involves_child,guardian_consent,public_share,people_in_media) VALUES($1,'restore-proof','fictional','Restore proof','Fictional','Fictional',true,false,false,false,false)", [field]);
    // Real image bytes (a small valid WebP-sized blob) must survive dump and restore byte for byte.
    const imageBytes = require('node:crypto').randomBytes(4096);
    const imageSha = createHash('sha256').update(imageBytes).digest('hex');
    await source.query("INSERT INTO srca_demo.photo(photo_id,photo_alt_text,photo_publication_status) VALUES('RESTORE-PHOTO','Fictional restore photo','draft')");
    await source.query("INSERT INTO srca_demo.photo_image(photo_id,image_bytes,mime_type,byte_size,sha256,width_px,height_px) VALUES('RESTORE-PHOTO',$1,'image/webp',$2,$3,10,10)", [imageBytes, imageBytes.length, imageSha]);
    const evidence = (await source.query("INSERT INTO srca_demo.evidence(field_entry_id,evidence_number,evidence_type,evidence_file_key) VALUES($1,1,'site_photo','database:restore-proof') RETURNING evidence_id", [field])).rows[0].evidence_id;
    await source.query("INSERT INTO srca_demo.evidence_image(evidence_id,client_attachment_id,image_bytes,mime_type,byte_size,sha256,width_px,height_px) VALUES($1,'restore-proof-attachment',$2,'image/webp',$3,$4,10,10)", [evidence, imageBytes, imageBytes.length, imageSha]);
    // Consent rows that point at a report and at an evidence photo, plus the derived state they produce.
    await source.query("INSERT INTO srca_demo.consent(consent_id,field_entry_id,purpose,origin,subject_ref,guardian_required,recorded_by_staff_id,decision,recorded_at,method) VALUES('restore-consent-record',$1,'record_activity','recorded','RESTORE-REF',false,$2,'granted',now(),'verbal'),('restore-consent-share',$1,'share_anonymous_result','recorded','RESTORE-REF',false,$2,'granted',now(),'written')", [field, staff]);
    await source.query("INSERT INTO srca_demo.consent(consent_id,evidence_id,purpose,origin,subject_ref,guardian_required,recorded_by_staff_id,decision,recorded_at,method) VALUES('restore-consent-evidence',$1,'record_activity','recorded','RESTORE-REF',false,$2,'granted',now(),'verbal')", [evidence, staff]);
    const expected = await snapshot(source);
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'srca-restore-proof-'));
    await fs.chmod(temporary, 0o700);
    const archive = path.join(temporary, 'application.dump');
    stage = 'pg_dump disposable source';
    await runTool(await tool('pg_dump'), ['--format=custom', '--schema=srca_demo', '--no-owner', '--no-acl', '--file', archive], databases[0].uri);
    await fs.chmod(archive, 0o600);
    stage = 'pg_restore disposable target';
    await runTool(await tool('pg_restore'), ['--exit-on-error', '--no-owner', '--no-acl', '--dbname', names[1], archive], databases[1].uri);
    stage = 'compare restored schema and records';
    const actual = await snapshot(target);
    // Avoid assertion diagnostics that would print row values or schema defaults.
    assert(JSON.stringify(actual) === JSON.stringify(expected), 'Restored metadata, row fingerprints or sequence states differ');
    assert.equal((await target.query("SELECT count(*)::int AS n FROM srca_demo.inquiry WHERE inquiry_id='RESTORE-PROOF'")).rows[0].n, 1);
    assert.equal((await target.query('SELECT count(*)::int AS n FROM srca_demo.field_entry WHERE field_entry_id=$1 AND entered_by_staff_id=$2', [field, staff])).rows[0].n, 1);
    const states = async (db) => JSON.stringify((await db.query('SELECT record_state, share_state FROM srca_demo.field_entry_consent_status WHERE field_entry_id=$1', [field])).rows);
    assert.equal(await states(target), await states(source), 'Restored consent state differs');
    assert.equal(JSON.parse(await states(target))[0].share_state, 'recorded');
    assert.equal((await target.query('SELECT count(*)::int AS n FROM srca_demo.consent WHERE field_entry_id=$1 OR evidence_id=$2', [field, evidence])).rows[0].n, 3);
    for (const table of ['photo_image', 'evidence_image']) {
      const restoredImage = (await target.query(`SELECT image_bytes, sha256 FROM srca_demo.${table}`)).rows[0];
      assert(Buffer.compare(restoredImage.image_bytes, imageBytes) === 0 && restoredImage.sha256 === imageSha, `Restored ${table} bytes differ`);
    }
    // Check continuation on BOTH disposable databases, after the equality snapshot.
    for (const sequence of expected.metadata.sequences) {
      const qualified = 'srca_demo.' + quote(sequence.sequencename);
      const nextSource = (await source.query('SELECT nextval($1::regclass)::text AS n', [qualified])).rows[0].n;
      const nextTarget = (await target.query('SELECT nextval($1::regclass)::text AS n', [qualified])).rows[0].n;
      assert.equal(nextTarget, nextSource, 'Restored sequence does not continue identically');
    }
    console.log(`PASS: ${manifest.tables.length} tables, including photo_image and evidence_image bytes;`+' columns, constraints, indexes, RLS flags, sequence definitions/state, all-row fingerprints and core sample reads match.');
    console.log(`PASS: ${expected.metadata.sequences.length} restored sequences continue identically. Configured application database was neither dumped nor restored.`);
  } catch (error) {
    console.error(`Restore proof failed during ${stage}:`, /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'VALIDATION_FAILED');
    throw error;
  } finally {
    const failures = [];
    for (const { db } of databases) { try { await db.end(); } catch { failures.push('connection cleanup'); } }
    for (const name of created.reverse()) {
      try { await admin.query(`DROP DATABASE ${quote(name)} WITH (FORCE)`); } catch { failures.push('disposable database cleanup'); }
    }
    if (temporary) { try { await fs.rm(temporary, { recursive: true, force: true }); } catch { failures.push('temporary archive cleanup'); } }
    await admin.end();
    if (failures.length) throw Object.assign(new Error('Cleanup incomplete'), { code: 'CLEANUP_FAILED' });
    console.log('Cleanup complete: disposable source/target databases and private temporary archive removed.');
  }
}
main().catch(() => { process.exitCode = 1; });
