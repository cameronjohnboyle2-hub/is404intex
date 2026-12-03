// PostgreSQL pool selection for local, Supabase-test and AWS targets with guarded application connection options.
const fs = require('node:fs');
const { Pool } = require('pg');

const SUPABASE_PROJECT = 'lverszixphezoppnqipl';
const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];
const connectionVariables = {
  local: 'LOCAL_DATABASE_URL',
  supabase: 'SUPABASE_DATABASE_URL',
  aws: 'AWS_DATABASE_URL',
};

// Parse only PostgreSQL URIs and replace parser errors so credentials never appear in messages.
function parseDatabaseUrl(value) {
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error();
    return url;
  } catch {
    // URL parser errors can include the input. Never expose a connection URI in an error.
    throw new Error('A valid PostgreSQL connection URL is required.');
  }
}

// Restrict hosted Supabase connections to this project's direct host or its matching pooler identity.
function validateSupabaseProject(url) {
  const directHost = `db.${SUPABASE_PROJECT}.supabase.co`;
  let username;
  try { username = decodeURIComponent(url.username); }
  catch { throw new Error('Invalid database username encoding.'); }
  const expectedPooler = url.hostname.endsWith('.pooler.supabase.com')
    && username === `postgres.${SUPABASE_PROJECT}`;
  if (url.hostname !== directHost && !expectedPooler) {
    throw new Error('Supabase connection must select the approved project.');
  }
}

// Backend only: never import database credentials into React.
// Select an environment URL, enforce local/hosted boundaries, and require verified TLS for remote pools.
function connectionOptions({ target = process.env.DATABASE_TARGET || 'local', localOnly = false } = {}) {
  if (!Object.hasOwn(connectionVariables, target)) throw new Error('Invalid DATABASE_TARGET.');
  if (localOnly && target !== 'local') throw new Error('Local-only routes cannot use a hosted database.');
  if (localOnly && process.env.NODE_ENV === 'production') throw new Error('Local-only routes cannot run in production.');

  const connectionString = process.env[connectionVariables[target]];
  if (!connectionString) throw new Error(`Missing database URL for ${target}.`);
  const url = parseDatabaseUrl(connectionString);
  // pg accepts query parameters that override URI host/user fields. Reject them so the
  // validated local host or Supabase project cannot be replaced during parsing.
  for (const key of ['host', 'hostaddr', 'user', 'password', 'port', 'database', 'service']) {
    if (url.searchParams.has(key)) throw new Error('Database routing overrides are not supported in URL query parameters.');
  }
  const isLoopback = loopbackHosts.includes(url.hostname);
  if (target === 'local' && !isLoopback) throw new Error('Local database must use localhost.');
  if (target !== 'local' && isLoopback) throw new Error('Hosted database must use a remote host.');
  if (target === 'supabase') validateSupabaseProject(url);

  const options = { connectionTimeoutMillis: 10000 };
  if (target !== 'local') {
    // pg's URL SSL settings replace its ssl object. Remove every such setting so
    // neither sslmode=no-verify nor ssl=false can disable certificate verification.
    for (const key of ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslnegotiation', 'uselibpqcompat']) {
      url.searchParams.delete(key);
    }
    options.ssl = { rejectUnauthorized: true };
    if (process.env.DATABASE_CA_FILE) {
      options.ssl.ca = fs.readFileSync(process.env.DATABASE_CA_FILE, 'utf8');
    }
  }
  options.connectionString = url.toString();
  return options;
}

// Create a pg pool using the validated options for the requested target.
function createPool(options) {
  return new Pool(connectionOptions(options));
}

// Prototype authentication may use Supabase only from a loopback development server.
// Production and public network binding still require the finalized hosted backend.
// Keep prototype Supabase access on a loopback development server; other application routes stay local-only.
function applicationConnectionOptions() {
  const target = process.env.DATABASE_TARGET || 'local';
  // Production path (Elastic Beanstalk + RDS/Aurora). It only runs in production mode, so the
  // laptop-only Supabase and local-database switches below can never be reached on Beanstalk.
  if (target === 'aws') {
    if (process.env.NODE_ENV !== 'production') {
      throw new Error('DATABASE_TARGET=aws requires NODE_ENV=production.');
    }
    if (process.env.ENABLE_SUPABASE_LOCAL_TESTING === 'true') {
      throw new Error('ENABLE_SUPABASE_LOCAL_TESTING must not be set in production.');
    }
    // TLS to RDS is always verified against the AWS CA bundle; refuse to start without it
    // rather than silently falling back to an unverified or system-trust connection.
    if (!process.env.DATABASE_CA_FILE || !fs.existsSync(process.env.DATABASE_CA_FILE)) {
      throw new Error('DATABASE_CA_FILE must point to the AWS RDS CA bundle in production.');
    }
    return { ...connectionOptions({ target }), max: Number.parseInt(process.env.DATABASE_POOL_MAX || '10', 10) };
  }
  if (target === 'supabase' && process.env.ENABLE_SUPABASE_LOCAL_TESTING === 'true') {
    if (process.env.NODE_ENV === 'production' || process.env.HOST !== '127.0.0.1') {
      throw new Error('Supabase development testing requires non-production mode and HOST=127.0.0.1.');
    }
    return connectionOptions({ target });
  }
  return connectionOptions({ localOnly: true });
}

// Build the application pool from the local-only or explicitly enabled development options above.
function createApplicationPool() {
  return new Pool(applicationConnectionOptions());
}

module.exports = { connectionOptions, createPool, applicationConnectionOptions, createApplicationPool };
