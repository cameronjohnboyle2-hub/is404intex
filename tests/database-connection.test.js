// API/database verification uses Node.js to check explicit database targets, loopback guards and hosted TLS validation without connecting to a database. Fixtures are test evidence, not proof of deployed services.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { connectionOptions } = require('../database/connection');
const { schemaQueries, differences } = require('../scripts/check-database-schema');

function withEnvironment(values, callback) {
  const keys = ['DATABASE_TARGET', 'LOCAL_DATABASE_URL', 'SUPABASE_DATABASE_URL', 'AWS_DATABASE_URL', 'DATABASE_CA_FILE', 'NODE_ENV'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    Object.assign(process.env, values);
    callback();
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

const directUrl = 'postgresql://postgres:fictional@db.lverszixphezoppnqipl.supabase.co:5432/postgres';
const poolerUrl = 'postgresql://postgres.lverszixphezoppnqipl:fictional@aws-0-example.pooler.supabase.com:5432/postgres';

test('local options accept only loopback PostgreSQL and preserve local-only boundaries', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    withEnvironment({ LOCAL_DATABASE_URL: `postgresql://test@${host}:5432/local` }, () => {
      assert.equal(new URL(connectionOptions({ localOnly: true }).connectionString).hostname, host);
    });
  }
  withEnvironment({ LOCAL_DATABASE_URL: 'postgresql://test@remote.invalid/local' }, () => {
    assert.throws(() => connectionOptions(), /localhost/);
  });
  withEnvironment({ LOCAL_DATABASE_URL: 'postgresql://test@localhost/local', NODE_ENV: 'production' }, () => {
    assert.throws(() => connectionOptions({ localOnly: true }), /production/);
  });
  withEnvironment({ SUPABASE_DATABASE_URL: directUrl }, () => {
    assert.throws(() => connectionOptions({ target: 'supabase', localOnly: true }), /Local-only/);
  });
});

test('hosted options select only the approved Supabase direct or project pooler connection', () => {
  for (const url of [directUrl, poolerUrl]) {
    withEnvironment({ SUPABASE_DATABASE_URL: url }, () => {
      assert.equal(connectionOptions({ target: 'supabase' }).ssl.rejectUnauthorized, true);
    });
  }
  for (const url of [
    directUrl.replace('db.lverszixphezoppnqipl', 'db.otherproject'),
    poolerUrl.replace('postgres.lverszixphezoppnqipl', 'postgres.otherproject'),
    directUrl.replace('db.lverszixphezoppnqipl.supabase.co', 'unrelated.invalid'),
    'postgresql://postgres:fictional@localhost/postgres',
  ]) {
    withEnvironment({ SUPABASE_DATABASE_URL: url }, () => {
      assert.throws(() => connectionOptions({ target: 'supabase' }), /approved project|remote host/);
    });
  }
});

test('URI query parameters cannot bypass host/project checks or disable verified TLS', () => {
  for (const override of ['host=remote.invalid', 'user=postgres.otherproject', 'hostaddr=127.0.0.2', 'port=6432']) {
    withEnvironment({ LOCAL_DATABASE_URL: `postgresql://test@localhost/local?${override}` }, () => {
      assert.throws(() => connectionOptions(), /routing overrides/);
    });
  }
  for (const suffix of ['ssl=false', 'sslmode=no-verify', 'sslmode=disable&uselibpqcompat=true', 'sslcert=unread-file&sslkey=unread-key&sslrootcert=unread-root']) {
    withEnvironment({ SUPABASE_DATABASE_URL: directUrl + '?' + suffix }, () => {
      const options = connectionOptions({ target: 'supabase' });
      // Constructing a Client parses pg's effective configuration without opening a socket.
      const client = new Client(options);
      assert.equal(client.connectionParameters.ssl.rejectUnauthorized, true);
      assert.equal(new URL(options.connectionString).search, '');
    });
  }
});

test('invalid configuration errors do not include URI passwords', () => {
  for (const value of ['postgresql://user:private-password@[broken', 'https://user:private-password@example.invalid']) {
    withEnvironment({ LOCAL_DATABASE_URL: value }, () => {
      assert.throws(() => connectionOptions(), error => !error.message.includes('private-password'));
    });
  }
  withEnvironment({}, () => {
    assert.throws(() => connectionOptions({ target: 'constructor' }), /Invalid DATABASE_TARGET/);
    assert.throws(() => connectionOptions(), /Missing database URL/);
  });
});

test('schema comparison detects grants, sequence definitions, functions and triggers without row data', () => {
  const local = Object.fromEntries(Object.keys(schemaQueries).map(category => [category, []]));
  const remote = structuredClone(local);
  local.triggers.push({ relname: 'inquiry', tgname: 'updated' });
  remote.schemaGrants.push({ grantee: 'anon', privilege_type: 'USAGE' });
  assert.deepEqual(differences(local, remote).map(change => change.category), ['triggers', 'schemaGrants']);
  for (const category of ['sequences', 'functions', 'relationGrants', 'columnGrants', 'functionGrants', 'defaultGrants']) {
    assert.ok(schemaQueries[category]);
  }
  assert.equal(Object.values(schemaQueries).some(sql => /last_value|SELECT\s+\*\s+FROM\s+srca_demo/i.test(sql)), false);
});

test('Supabase application mode requires explicit loopback development opt-in', () => {
  const { applicationConnectionOptions } = require('../database/connection');
  const savedHost = process.env.HOST;
  const savedFlag = process.env.ENABLE_SUPABASE_LOCAL_TESTING;
  try {
    withEnvironment({ DATABASE_TARGET: 'supabase', SUPABASE_DATABASE_URL: directUrl }, () => {
      delete process.env.ENABLE_SUPABASE_LOCAL_TESTING;
      assert.throws(() => applicationConnectionOptions(), /Local-only/);
      process.env.ENABLE_SUPABASE_LOCAL_TESTING = 'true';
      process.env.HOST = '0.0.0.0';
      assert.throws(() => applicationConnectionOptions(), /HOST=127/);
      process.env.HOST = '127.0.0.1';
      assert.equal(applicationConnectionOptions().ssl.rejectUnauthorized, true);
      process.env.NODE_ENV = 'production';
      assert.throws(() => applicationConnectionOptions(), /non-production/);
    });
  } finally {
    if (savedHost === undefined) delete process.env.HOST; else process.env.HOST = savedHost;
    if (savedFlag === undefined) delete process.env.ENABLE_SUPABASE_LOCAL_TESTING;
    else process.env.ENABLE_SUPABASE_LOCAL_TESTING = savedFlag;
  }
});
