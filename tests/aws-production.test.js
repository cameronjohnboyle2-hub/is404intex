// Boots the real server in PRODUCTION mode with a deliberately unreachable fake AWS database
// address (db.example.invalid). This proves the Beanstalk wiring (production database path,
// load-balancer HTTPS handling, health checks, fail-fast configuration) without any real AWS
// resource. It does NOT prove a real RDS connection; that is the live-site walkthrough.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtempSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dir = mkdtempSync(path.join(tmpdir(), 'srca-aws-test-'));
const caFile = path.join(dir, 'fake-ca.pem');
writeFileSync(caFile, '-----BEGIN CERTIFICATE-----\nFAKE-FOR-TEST\n-----END CERTIFICATE-----\n');

const baseEnv = {
  PATH: process.env.PATH, NODE_ENV: 'production', HOST: '127.0.0.1', DATABASE_TARGET: 'aws',
  AWS_DATABASE_URL: 'postgres://srca_app:not-a-real-password@db.example.invalid:5432/srca',
  DATABASE_CA_FILE: caFile, ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_LOCAL_INQUIRIES: 'true',
  TRUST_PROXY_HOPS: '2',
};

async function startServer(port, extra = {}) {
  const child = spawn(process.execPath, ['server.js'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...baseEnv, PORT: String(port), ...extra } });
  let startupOutput = '';
  child.stderr.on('data', (chunk) => { startupOutput += chunk; });
  child.stdout.on('data', (chunk) => { startupOutput += chunk; });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Server exited during startup: ${startupOutput}`);
    try { if ((await fetch(`http://127.0.0.1:${port}/health`, { redirect: 'manual' })).status === 200) return child; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Server did not start.');
}
async function stop(child) { if (child.exitCode === null) { const done = once(child, 'exit'); child.kill('SIGTERM'); await done; } }
function runToExit(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['server.js'], { cwd: root, env: { PATH: process.env.PATH, PORT: '3590', ...env } });
    let output = ''; child.stderr.on('data', (chunk) => { output += chunk; }); child.stdout.on('data', (chunk) => { output += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 8000);
    child.on('exit', (code) => { clearTimeout(timer); resolve({ code, output }); });
  });
}

test('production server with the AWS database path', async (t) => {
  const withRedirect = await startServer(3581, { FORCE_HTTPS: 'true' });
  const noRedirect = await startServer(3582);
  t.after(async () => { await stop(withRedirect); await stop(noRedirect); });
  const a = 'http://127.0.0.1:3581', b = 'http://127.0.0.1:3582';

  await t.test('/health answers 200 over plain HTTP and never needs the database', async () => {
    const res = await fetch(a + '/health', { redirect: 'manual' });
    assert.equal(res.status, 200); assert.deepEqual(await res.json(), { status: 'ok' });
  });
  await t.test('/health/db reports unavailable without leaking connection details', async () => {
    const res = await fetch(b + '/health/db'); const text = await res.text();
    assert.equal(res.status, 503); assert(!text.includes('example.invalid') && !text.includes('not-a-real-password'), text);
  });
  await t.test('plain HTTP is redirected to HTTPS; the load balancer header counts as HTTPS', async () => {
    const http = await fetch(a + '/staff/admin?x=1', { redirect: 'manual' });
    assert.equal(http.status, 301); assert.equal(http.headers.get('location'), 'https://127.0.0.1:3581/staff/admin?x=1');
    const https = await fetch(a + '/', { redirect: 'manual', headers: { 'X-Forwarded-Proto': 'https' } });
    assert.notEqual(https.status, 301);
  });
  await t.test('sign-in origin check accepts the https origin behind the load balancer, not without it', async () => {
    const post = (headers) => fetch(b + '/auth/password', { method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/json', Origin: 'https://127.0.0.1:3582', ...headers },
      body: JSON.stringify({ email: 'nobody@example.invalid', password: 'x' }) });
    const behindProxy = await post({ 'X-Forwarded-Proto': 'https' });
    assert.notEqual(behindProxy.status, 403, 'https origin must be accepted when the load balancer says https');
    const direct = await post({});
    assert.equal(direct.status, 403, 'an https origin must be refused on a plain-HTTP connection');
  });
  await t.test('staff APIs refuse anonymous visitors', async () => {
    for (const url of ['/api/staff/inquiries', '/api/staff/field-entries', '/auth/me']) {
      assert.equal((await fetch(b + url, { headers: { 'X-Forwarded-Proto': 'https' } })).status, 401, url);
    }
  });
});

test('unsafe production settings stop the server at startup', async () => {
  const noCa = await runToExit({ ...baseEnv, DATABASE_CA_FILE: '' });
  assert.notEqual(noCa.code, 0); assert.match(noCa.output, /DATABASE_CA_FILE/);
  const laptopSwitch = await runToExit({ ...baseEnv, ENABLE_SUPABASE_LOCAL_TESTING: 'true' });
  assert.notEqual(laptopSwitch.code, 0); assert.match(laptopSwitch.output, /ENABLE_SUPABASE_LOCAL_TESTING/);
  const localDbInProduction = await runToExit({ ...baseEnv, DATABASE_TARGET: 'local', LOCAL_DATABASE_URL: 'postgres://u:p@127.0.0.1/db' });
  assert.notEqual(localDbInProduction.code, 0); assert.match(localDbInProduction.output, /production/i);
  for (const result of [noCa, laptopSwitch, localDbInProduction]) assert(!result.output.includes('not-a-real-password'));
});
