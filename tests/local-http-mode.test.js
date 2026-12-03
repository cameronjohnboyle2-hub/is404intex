// API/database verification uses Node.js to check loopback-only development HTTP guards, cookies and origin checks. Fixtures are test evidence, not proof of deployed services.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { randomBytes, randomUUID, scryptSync } = require('node:crypto');
const path = require('node:path');
const { once } = require('node:events');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { Pool } = require('pg');
const cwd = path.join(__dirname, '..');

async function freePort() {
  const probe = net.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve)); return port;
}
function start(args, env) {
  const child = spawn(process.execPath, ['server.js', ...args], { cwd,
    env: { ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', GOOGLE_CLIENT_ID: '', FACEBOOK_APP_ID: '', FACEBOOK_APP_SECRET: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'] });
  const result = { child, output: '' };
  child.stdout.on('data', chunk => { result.output += chunk; });
  child.stderr.on('data', chunk => { result.output += chunk; });
  return result;
}
async function stop(child) {
  if (child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
}
async function ready(server) {
  for (let count = 0; count < 100; count++) {
    if (server.output.includes('SR&C server listening at ')) return;
    if (server.child.exitCode !== null) throw new Error(server.output);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Local test server did not start: ' + server.output);
}
function request(protocol, port, route, body) {
  const origin = `${protocol}://127.0.0.1:${port}`;
  return new Promise((resolve, reject) => {
    const req = (protocol === 'https' ? https : http).request(origin + route, {
      method: body ? 'POST' : 'GET', rejectUnauthorized: false,
      headers: { Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    }, res => { let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text })); });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('local HTTP mode refuses unsafe configurations before listening', { timeout: 15000 }, async t => {
  for (const [name, env] of [
    ['production', { NODE_ENV: 'production', ENABLE_LOCAL_STAFF_AUTH: 'true' }],
    ['disabled database authentication', { ENABLE_LOCAL_STAFF_AUTH: 'false' }],
    ['non-loopback binding', { ENABLE_LOCAL_STAFF_AUTH: 'true', HOST: '0.0.0.0' }],
  ]) await t.test(name, async () => {
    const server = start(['--local-http'], env);
    try {
      const [code] = await once(server.child, 'exit'); assert.notEqual(code, 0);
      assert.match(server.output, /--local-http requires local database authentication, non-production mode, and 127\.0\.0\.1 binding/);
      assert.equal(server.output.includes('server listening'), false);
    } finally { await stop(server.child); }
  });
});

test('explicit local HTTP uses loopback and non-Secure session cookies; default remains HTTPS', { timeout: 20000 }, async t => {
  const url = new URL(process.env.LOCAL_DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  const pool = new Pool({ connectionString: url.toString() });
  const id = 'http-mode-qa-' + randomUUID();
  const email = id + '@example.invalid';
  try {
    await pool.query("INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_email,staff_role,staff_access_active) VALUES ($1,'Fictional HTTP QA',$2,'Admin',true)", [id,email]);
    const rows = [{ email }];
    const password = randomBytes(24).toString('hex'); const salt = randomBytes(16);
    const hashes = JSON.stringify({ [rows[0].email]: { salt: salt.toString('hex'), hash: scryptSync(password, salt, 64).toString('hex') } });
    for (const protocol of ['http', 'https']) await t.test(protocol, async () => {
      const port = await freePort();
      const server = start(protocol === 'http' ? ['--local-http'] : [], {
        ENABLE_LOCAL_STAFF_AUTH: 'true', STAFF_PASSWORD_HASHES: hashes, PORT: String(port), HTTPS_PORT: String(port),
      });
      try {
        await ready(server); assert.ok(server.output.includes(`${protocol}://127.0.0.1:${port}`));
        assert.equal((await request(protocol, port, '/auth/me')).status, 401);
        const response = await request(protocol, port, '/auth/password', { email: rows[0].email, password });
        assert.equal(response.status, 200);
        const cookie = response.headers['set-cookie'][0];
        assert.match(cookie, /HttpOnly; SameSite=Lax; Path=\//);
        assert.ok(cookie.startsWith(protocol === 'http' ? 'src_staff_local_http_session=' : 'src_staff_session='));
        assert.equal(/; Secure(?:;|$)/.test(cookie), protocol === 'https');
      } finally { await stop(server.child); }
    });
  } finally { await pool.query('DELETE FROM srca_demo.staff WHERE staff_id=$1 AND staff_email=$2', [id,email]); await pool.end(); }
});
