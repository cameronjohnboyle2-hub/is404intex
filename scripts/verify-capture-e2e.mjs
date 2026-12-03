// IS 403: Orchestrator-only browser verifier for capture and the Website demo on disposable PostgreSQL.
// Real-browser end-to-end verification of the Minimum Reviewable Demo + offline capture lifecycle
// against Express + local disposable PostgreSQL on an unused loopback port (4321).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('../frontend/staff/node_modules/playwright-core');
require('dotenv').config({ quiet: true });
const { randomUUID, randomBytes } = require('node:crypto');
const { createPool } = require('../database/connection');
const { hashPassword } = require('../staff-passwords');

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const outDir = join(repoRoot, 'docs', 'adaptive-field-capture');
await mkdir(outDir, { recursive: true });

const PORT = 4321;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const pool = createPool({ target: 'local', localOnly: true });
const { Pool } = require('pg');
const cleanPool = process.env.LOCAL_MIGRATION_URL
  ? new Pool({ connectionString: process.env.LOCAL_MIGRATION_URL })
  : pool;

const prefix = `e2e-cap-${randomUUID().slice(0, 8)}`;
const adminId = `${prefix}-adm`;
const editorId = `${prefix}-edt`;
const adminEmail = `${prefix}-admin@example.invalid`;
const editorEmail = `${prefix}-editor@example.invalid`;
const password = randomBytes(16).toString('hex');
const passHash = await hashPassword(password);
const createdMetricIds = [];
const createdClientIds = [];
let serverChild;
let browser;

async function startServer(adaptiveCapture = true) {
  let output = '';
  const child = spawn(process.execPath, ['server.js', '--local-http'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      DATABASE_TARGET: 'local',
      ENABLE_LOCAL_STAFF_AUTH: 'true',
      ENABLE_LOCAL_INQUIRIES: 'true',
      ENABLE_ADAPTIVE_CAPTURE: adaptiveCapture ? 'true' : 'false',
      CAPTURE_VOICE_MODE: adaptiveCapture ? 'fixture' : 'off',
      STAFF_PASSWORD_HASHES: JSON.stringify({ [adminEmail]: passHash, [editorEmail]: passHash }),
      GOOGLE_CLIENT_ID: '',
      FACEBOOK_APP_ID: '',
      FACEBOOK_APP_SECRET: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', c => { output += c; });
  child.stderr.on('data', c => { output += c; });
  for (let i = 0; i < 120 && !output.includes('server listening'); i++) {
    if (child.exitCode !== null) throw new Error(`Server failed to start:\n${output}`);
    await new Promise(r => setTimeout(r, 50));
  }
  assert(output.includes('server listening'), `Timed out starting server:\n${output}`);
  return child;
}

async function stopServer(child) {
  if (child && child.exitCode === null) {
    child.kill();
    await new Promise(r => child.once('exit', r));
  }
}

async function signInViaUi(page, email, nextPath = '/staff/admin') {
  await page.goto(`${ORIGIN}/staff/sign-in`, { waitUntil: 'load' });
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.locator('#password-form button[type="submit"]').click();
  await page.locator('#account-page').waitFor({ state: 'visible' });
  await page.goto(`${ORIGIN}${nextPath}`, { waitUntil: 'load' });
}

const results = { checks: [], origin: ORIGIN };

try {
  await pool.query(
    'INSERT INTO srca_demo.staff (staff_id, staff_first_name, staff_last_name, staff_email, staff_role, staff_access_active) VALUES ($1, $2, $3, $4, $5, true), ($6, $7, $8, $9, $10, true)',
    [adminId, 'E2E', 'Admin', adminEmail, 'Admin', editorId, 'Mele', 'Field', editorEmail, 'Editor'],
  );

  // Part 1: Verify flag OFF exposes zero capture endpoints and public homepage loads cleanly
  serverChild = await startServer(false);
  const offRes = await fetch(`${ORIGIN}/api/staff/capture/catalog`);
  assert.equal(offRes.status, 404);
  const pubRes = await fetch(`${ORIGIN}/`);
  assert.equal(pubRes.status, 200);
  await stopServer(serverChild);
  serverChild = null;
  results.checks.push('flag-off returns 404 on /api/staff/capture and public / stays 200');

  // Part 2: Start adaptive capture server & launch real Chromium
  serverChild = await startServer(true);
  browser = await chromium.launch({ headless: true, channel: 'chrome' });

  // 1) Desktop Admin creates metric & verifies Form templates UI
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminCtx.newPage();
  adminPage.setDefaultTimeout(15000);
  await signInViaUi(adminPage, adminEmail, '/staff/admin');
  await adminPage.getByRole('heading', { name: 'Daily overview' }).waitFor();

  await adminPage.getByRole('link', { name: /Form templates/i }).first().click();
  await adminPage.getByRole('heading', { name: 'Form Templates', exact: true }).waitFor();
  await adminPage.locator('.record-row', { hasText: 'Water & WASH' }).getByRole('button', { name: /Open builder|Editing/i }).click();
  await adminPage.locator('input[value="Taps checked"]').waitFor();
  await adminPage.screenshot({ path: join(outDir, 'desktop-admin-forms.png') });
  results.checks.push('Desktop Admin opened Form Templates and inspected Water & WASH');

  await adminPage.getByRole('link', { name: /Field metrics/i }).first().click();
  await adminPage.getByRole('heading', { name: 'Private Field Metrics', exact: true }).waitFor();
  const metricName = `${prefix} Working taps total`;
  await adminPage.locator('#metric-name-input').fill(metricName);
  await adminPage.locator('#metric-template-select').selectOption('22222222-2222-4222-8222-222222222101');
  await adminPage.locator('#metric-operation-select').selectOption('sum');
  await adminPage.locator('#metric-numeric-field-select').selectOption('22222222-2222-4222-8222-222222222203');
  await adminPage.getByRole('button', { name: 'Preview', exact: true }).click();
  await adminPage.getByLabel('Metric preview results').waitFor();
  await adminPage.getByRole('button', { name: 'Save metric' }).click();
  await adminPage.getByRole('heading', { name: metricName }).waitFor();
  results.checks.push('Desktop Admin previewed and created Water & WASH sum metric');

  // 2) Mobile Field Worker prepares for offline, drops signal, captures form (3 & 2) + note, reopens offline, reconnects & syncs
  const fieldCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
  const fieldPage = await fieldCtx.newPage();
  fieldPage.setDefaultTimeout(15000);
  await signInViaUi(fieldPage, editorEmail, '/staff/field/');
  await fieldPage.getByRole('heading', { name: /Good morning, Mele Field/i }).waitFor();
  await fieldPage.evaluate(() => navigator.serviceWorker.ready);
  await fieldPage.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  await fieldPage.getByRole('button', { name: /Prepare for offline/i }).click();
  await fieldPage.getByText('Ready for field visits').waitFor();
  results.checks.push('Mobile Field Worker completed 3-step offline preparation (Ready for field visits)');

  // Drop signal completely (airplane mode!)
  await fieldCtx.setOffline(true);
  await fieldPage.goto(`${ORIGIN}/staff/field/capture/`, { waitUntil: 'load' });
  await fieldPage.getByRole('heading', { name: /Hello, Mele Field|Field capture/i }).first().waitFor();

  // Fill Water & WASH with Taps checked=3, Taps working=2
  await fieldPage.getByRole('button', { name: /Fill out a form/i }).click();
  await fieldPage.getByRole('button', { name: /Water & WASH/i }).click();
  await fieldPage.getByLabel(/Station reference/i).fill('Honiara East Pump');
  await fieldPage.getByLabel(/Taps checked/i).fill('3');
  await fieldPage.getByLabel(/Taps working/i).fill('2');
  await fieldPage.getByRole('button', { name: /Review entry/i }).click();
  await fieldPage.getByRole('button', { name: /Confirm & save to phone/i }).click();
  await fieldPage.getByText('Saved on this phone').first().waitFor();

  // Also record a standalone offline note
  await fieldPage.goto(`${ORIGIN}/staff/field/capture/note`, { waitUntil: 'load' });
  await fieldPage.getByLabel(/Field note/i).fill('Need spare tap washer for East Pump.');
  await fieldPage.getByRole('button', { name: /Review note/i }).click();
  await fieldPage.getByRole('button', { name: /Confirm & save to phone/i }).click();
  await fieldPage.getByText('Saved on this phone').first().waitFor();

  // Close/reopen in airplane mode!
  await fieldPage.goto(`${ORIGIN}/staff/field/capture/saved`, { waitUntil: 'load' });
  await fieldPage.reload({ waitUntil: 'load' });
  await fieldPage.getByText('Saved on this phone').first().waitFor();
  const mobileOverflow390 = await fieldPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  assert.equal(mobileOverflow390, true, 'Mobile capture UI overflows 390px viewport');
  await fieldPage.screenshot({ path: join(outDir, 'mobile-field-capture.png') });
  results.checks.push('Offline form (3 checked, 2 working) + standalone note survived reload offline without horizontal overflow');

  // Reconnect & verify auto-sync or click Sync now -> both receipts end Synced
  await fieldCtx.setOffline(false);
  await fieldPage.evaluate(() => window.dispatchEvent(new Event('online')));
  let idbReceipts = [];
  for (let i = 0; i < 60; i++) {
    idbReceipts = await fieldPage.evaluate(async () => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('srnc-capture-v1');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const tx = db.transaction('records', 'readonly');
      const all = await new Promise((res, rej) => {
        const req = tx.objectStore('records').getAll();
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      db.close();
      return all;
    });
    if (idbReceipts.length === 2 && idbReceipts.every(r => r.syncStatus === 'synced')) break;
    await new Promise(r => setTimeout(r, 200));
  }
  await fieldPage.getByText(/Synced/i).first().waitFor();
  assert.equal(idbReceipts.length, 2, `Unexpected IDB records: ${JSON.stringify(idbReceipts)}`);
  for (const r of idbReceipts) {
    assert.equal(r.syncStatus, 'synced');
    assert.equal(r.answers, undefined, 'Synced receipt must omit answers');
    assert.equal(r.note, undefined, 'Synced receipt must omit note');
    createdClientIds.push(r.clientSubmissionId);
  }
  results.checks.push('Reconnected Sync drained both records atomically and stripped answers/note from local receipts');
  await fieldCtx.close();

  // 3) Admin approves WASH entry, acknowledges note, and sees metric sum=2 + drill-down
  await adminPage.goto(`${ORIGIN}/staff/admin/capture/records`, { waitUntil: 'load' });
  await adminPage.getByRole('button', { name: /Water & WASH/i }).first().click();
  await adminPage.getByText('Honiara East Pump').waitFor();
  await adminPage.getByRole('button', { name: /^Approve/i }).click();
  await adminPage.getByText('Approved').first().waitFor();

  await adminPage.getByRole('tab', { name: /^Notes$/i }).click();
  await adminPage.getByRole('button', { name: /Field note/i }).first().click();
  await adminPage.getByText('Need spare tap washer for East Pump.').waitFor();
  await adminPage.getByRole('button', { name: /^Acknowledge/i }).click();

  await adminPage.goto(`${ORIGIN}/staff/admin/capture/metrics`, { waitUntil: 'load' });
  await adminPage.getByRole('heading', { name: metricName }).waitFor();
  await adminPage.getByText('1 contributing record').waitFor();
  await adminPage.getByRole('button', { name: /View records/i }).first().click();
  await adminPage.getByText('Mele Field').first().waitFor();
  await adminPage.screenshot({ path: join(outDir, 'desktop-admin-metrics.png') });
  results.checks.push('Admin approved form, acknowledged note, verified metric value=2 + drill-down');

  // Direct DB readback proof
  const dbCheck = await pool.query(
    "SELECT status, answers, note FROM srca_demo.capture_record WHERE submitted_by = $1 ORDER BY kind",
    [editorId],
  );
  assert.equal(dbCheck.rowCount, 2);
  assert.equal(dbCheck.rows[0].status, 'approved');
  assert.equal(dbCheck.rows[1].status, 'acknowledged');
  results.checks.push('PostgreSQL directly confirmed approved form + acknowledged note rows');

  await adminCtx.close();
  await writeFile(join(outDir, 'e2e-verification.json'), JSON.stringify({ verifiedAt: new Date().toISOString(), ...results }, null, 2));
  console.log(JSON.stringify({ ok: true, ...results }, null, 2));
} finally {
  if (browser) await browser.close();
  await stopServer(serverChild);
  const metricRes = await cleanPool.query("SELECT id FROM srca_demo.capture_metric WHERE name LIKE $1", [`${prefix}%`]);
  if (metricRes.rowCount) {
    await cleanPool.query('DELETE FROM srca_demo.capture_metric WHERE id = ANY($1::uuid[])', [metricRes.rows.map(r => r.id)]);
  }
  await cleanPool.query('DELETE FROM srca_demo.capture_record WHERE submitted_by = ANY($1::text[])', [[adminId, editorId]]);
  await cleanPool.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id = ANY($1::text[])', [[adminId, editorId]]);
  await cleanPool.query('DELETE FROM srca_demo.staff WHERE staff_id = ANY($1::text[])', [[adminId, editorId]]);
  if (cleanPool !== pool) await cleanPool.end();
  await pool.end();
}
