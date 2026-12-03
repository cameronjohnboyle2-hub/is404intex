// Actual browser -> local Express -> PostgreSQL. Use --supabase only after local passes.
// Fictional run-owned identities/records only; never reset schema or shared data.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const { chromium } = require('../frontend/public-site/node_modules/@playwright/test');
const { createPool } = require('../database/connection');

async function main() {
  const target = process.argv.includes('--supabase') ? 'supabase' : 'local';
  const pool = createPool({ target });
  const marker = `browser-qa-${randomUUID()}`;
  const staffIds = [marker + '-a', marker + '-b', marker + '-c', marker + '-d'];
  const roles = ['Admin', 'Admin', 'Viewer', 'Editor'];
  const password = randomBytes(24).toString('base64url');
  const emails = staffIds.map(id => id + '@example.invalid');
  const hashes = Object.fromEntries(emails.map(email => {
    const salt = randomBytes(16);
    return [email, { salt: salt.toString('hex'), hash: scryptSync(password, salt, 64).toString('hex') }];
  }));
  const port = target === 'local' ? 3471 : 3472;
  const origin = `http://127.0.0.1:${port}`;
  const evidence = path.join(__dirname, '../node_modules/.cache/field-browser', target);
  mkdirSync(evidence, { recursive: true });
  let child, browser;
  try {
    // Refuse to contact an unrelated existing process on this port.
    await new Promise((resolve, reject) => {
      const probe = require('node:net').createServer(); probe.once('error', reject);
      probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    });
    for (let i = 0; i < staffIds.length; i++) await pool.query(`
      INSERT INTO srca_demo.staff (staff_id,staff_first_name,staff_email,staff_role,staff_access_active)
      VALUES ($1,$2,$3,$4,true)`, [staffIds[i], `Fictional QA ${i + 1}`, emails[i], roles[i]]);
    // Same project choice as scripts/test-supabase-local.js; never reuse the local-only FIELD_PROJECT_ID.
    const projectId = target === 'local' ? 'LOCAL-MAP-DEMO-001' : (process.env.SUPABASE_TEST_PROJECT_ID || 'P1');
    assert.equal((await pool.query('SELECT 1 FROM srca_demo.project WHERE project_id=$1', [projectId])).rowCount, 1, 'Test project must exist (read-only check).');
    child = spawn(process.execPath, ['server.js', '--local-http'], {
      cwd: path.join(__dirname, '..'), stdio: 'ignore',
      env: { ...process.env, NODE_ENV: 'test', DATABASE_TARGET: target,
        ENABLE_SUPABASE_LOCAL_TESTING: target === 'supabase' ? 'true' : 'false',
        ENABLE_LOCAL_STAFF_AUTH: 'true', ENABLE_LOCAL_INQUIRIES: 'true',
        HOST: '127.0.0.1', PORT: String(port), FIELD_PROJECT_ID: projectId,
        STAFF_PASSWORD_HASHES: JSON.stringify(hashes) },
    });
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error('Local test server exited.');
      try { ready = (await fetch(origin + '/auth/me')).status === 401; } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(ready, 'Local test server must start.');
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const submitContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const reviewContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await submitContext.newPage();
    const reviewer = await reviewContext.newPage();
    async function signIn(context, index) {
      if (index === 0) {
        // Exercise the real sign-in form: success must open admin immediately,
        // without the former account screen and its extra "Open staff admin" link.
        const login = await context.newPage();
        await login.goto(origin + '/staff/sign-in');
        await login.locator('#email').fill(emails[index]);
        await login.locator('#password').fill(password);
        await login.locator('#password-form button[type="submit"]').click();
        await login.waitForURL(origin + '/staff/admin');
        await login.getByRole('heading', { name: 'Daily overview' }).waitFor();
        // A user who is already signed in should also skip the sign-in screen.
        await login.goto(origin + '/staff/sign-in');
        await login.waitForURL(origin + '/staff/admin');
        await login.close();
        console.log(`PASS ${target}: sign-in opens admin directly; existing session skips sign-in.`);
        return;
      }
      const response = await context.request.post(origin + '/auth/password', {
        headers: { Origin: origin }, data: { email: emails[index], password },
      });
      assert.equal(response.status(), 200, 'Fixture staff can sign in.');
    }
    await signIn(submitContext, 0); await signIn(reviewContext, 1);
    await page.goto(origin + '/staff/admin');
    await page.getByRole('heading', { name: 'Daily overview' }).waitFor();
    // Real links on the admin page connect to each typed form.
    for (const type of ['school_fee', 'wash_station']) {
      await page.goto(origin + '/staff/admin');
      await page.locator(`a[href="/staff/field/${type}"]`).first().click();
      await page.getByLabel('Type of visit').waitFor();
      assert.equal(await page.getByLabel('Type of visit').inputValue(), type);
      await page.reload();
      assert.equal(await page.getByLabel('Type of visit').inputValue(), type);
      // Browser Back returns to the admin page; Forward reopens the same typed form.
      await page.goBack();
      await page.getByRole('heading', { name: 'Daily overview' }).waitFor();
      await page.goForward();
      await page.getByLabel('Type of visit').waitFor();
      assert.equal(await page.getByLabel('Type of visit').inputValue(), type, 'Forward must reopen the typed form.');
      // The return link is an ordinary admin route.
      await page.getByRole('link', { name: /Return to staff portal/ }).click();
      await page.waitForURL(origin + '/staff/admin/field');
      await page.goto(origin + '/staff/field/' + type);
      assert.equal(await page.getByLabel('Type of visit').inputValue(), type, 'Direct URL must open the typed form.');
      await page.getByLabel('Short record title').fill(marker + '-' + type);
      await page.getByLabel('Community', { exact: true }).fill('Fictional browser community');
      await page.getByLabel(type === 'school_fee' ? 'School' : 'Station', { exact: true }).fill('Fictional browser site');
      await page.getByLabel('Visit notes').fill('Private browser QA note ' + marker);
      await page.getByLabel('Participant consent recorded', { exact: true }).check();
      await page.getByLabel('Participant agreed to public sharing', { exact: true }).check();
      await page.setViewportSize({ width: 390, height: 844 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile form must not overflow.');
      await page.screenshot({ path: path.join(evidence, type + '.png'), fullPage: true });
      await page.setViewportSize({ width: 1440, height: 1000 });
      // A failed save must be reported and must keep every entered value for retry.
      await page.route('**/api/staff/field-entries', route => route.request().method() === 'POST'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Simulated outage for browser QA.' }) })
        : route.continue());
      await page.getByRole('button', { name: 'Submit field entry', exact: true }).click();
      await page.getByRole('status').filter({ hasText: /./ }).first().waitFor();
      assert.equal(new URL(page.url()).pathname, '/staff/field/' + type, 'Failed save must stay on the form.');
      assert.equal(await page.getByLabel('Short record title').inputValue(), marker + '-' + type, 'Failed save must keep entered values.');
      assert.equal(await page.getByLabel('Participant consent recorded', { exact: true }).isChecked(), true);
      await page.unroute('**/api/staff/field-entries');
      const submitted = page.waitForResponse(response => response.url().endsWith('/api/staff/field-entries') && response.request().method() === 'POST');
      await page.getByRole('button', { name: 'Submit field entry', exact: true }).click();
      const response = await submitted;
      assert.equal(response.status(), 201);
      const id = (await response.json()).item.id;
      const saved = (await pool.query(`SELECT e.entered_by_staff_id,e.entry_type,e.field_review_status,d.amount
        FROM srca_demo.field_entry e JOIN srca_demo.field_entry_detail d USING(field_entry_id)
        WHERE e.field_entry_id=$1`, [id])).rows[0];
      assert.equal(saved.entered_by_staff_id, staffIds[0]);
      assert.equal(saved.entry_type, type); assert.equal(saved.field_review_status, 'pending');
      assert.equal(saved.amount, null, 'Blank optional amount must remain null.');
      // Policy: an Admin may approve their own submission, through the review screen.
      await page.goto(origin + '/staff/admin/field/' + id);
      await page.getByRole('button', { name: 'Approve submission', exact: true }).click();
      await page.getByText('This entry has already been reviewed.', { exact: false }).waitFor();
      const checked = (await pool.query('SELECT field_review_status,field_reviewed_by_staff_id FROM srca_demo.field_entry WHERE field_entry_id=$1', [id])).rows[0];
      assert.equal(checked.field_review_status, 'approved');
      assert.equal(checked.field_reviewed_by_staff_id, staffIds[0], 'The Admin who submitted may approve it.');
      const publicFeed = await (await fetch(origin + '/api/public-content')).text();
      assert(!publicFeed.includes('Private browser QA note ' + marker));
      console.log(`PASS ${target}: admin link, typed reload, mobile form, ${type} browser save and Admin self-approval persisted.`);
    }
    // Everyone other than an Admin needs an Admin's approval: an Editor submits, cannot approve, an Admin can.
    const editorContext = await browser.newContext();
    await signIn(editorContext, 3);
    const editorEntry = { clientId: randomUUID(), type: 'school_fee', title: marker + '-editor', community: 'Fictional browser community',
      site: 'Fictional browser site', visitDate: '2026-12-02', participantReference: 'Not recorded', notes: 'Private editor QA note',
      amount: null, involvesChild: false, consent: { participant: true, guardian: false, publicShare: false, method: 'verbal', subjectRef: 'QA-REF' }, peopleInMedia: [], privateEvidence: [] };
    const editorSaved = await editorContext.request.post(origin + '/api/staff/field-entries', { headers: { Origin: origin }, data: editorEntry });
    assert.equal(editorSaved.status(), 201, 'An Editor can submit a field entry.');
    const editorEntryId = (await editorSaved.json()).item.id;
    const editorTry = await editorContext.request.patch(origin + '/api/staff/field-entries/' + editorEntryId, { headers: { Origin: origin }, data: { status: 'approved' } });
    assert.equal(editorTry.status(), 403, 'An Editor cannot approve, even their own entry.');
    const adminTry = await reviewContext.request.patch(origin + '/api/staff/field-entries/' + editorEntryId, { headers: { Origin: origin }, data: { status: 'approved' } });
    assert.equal(adminTry.status(), 204, 'An Admin can approve an Editor\u2019s entry.');
    console.log(`PASS ${target}: Editor submission needs an Admin; Editor denied (403), Admin approves.`);
    // A Viewer has no field.submit capability: no links, and the direct URL is refused.
    const viewerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await signIn(viewerContext, 2);
    const viewer = await viewerContext.newPage();
    await viewer.goto(origin + '/staff/admin');
    await viewer.getByRole('heading', { name: 'Daily overview' }).waitFor();
    assert.equal(await viewer.locator('a[href^="/staff/field/"]').count(), 0, 'Viewer must not see field form links.');
    await viewer.goto(origin + '/staff/field/wash_station');
    await viewer.getByText('does not have permission to submit field entries', { exact: false }).first().waitFor();
    assert.equal(await viewer.getByRole('button', { name: 'Submit field entry' }).count(), 0);
    const denied = await viewerContext.request.post(origin + '/api/staff/field-entries', { headers: { Origin: origin }, data: {} });
    assert.equal(denied.status(), 403, 'Backend must refuse field submission from a Viewer.');
    console.log(`PASS ${target}: Viewer sees no form links, typed URL is refused, API returns 403.`);
    await page.goto(origin + '/staff/admin');
    await page.getByRole('heading', { name: 'Daily overview' }).waitFor();
    await page.screenshot({ path: path.join(evidence, 'admin.png'), fullPage: true });
    console.log('Browser evidence: ' + evidence);
  } finally {
    if (browser) await browser.close();
    if (child && child.exitCode === null) { const stopped = once(child, 'exit'); child.kill('SIGTERM'); await stopped; }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const ids = (await client.query('SELECT field_entry_id FROM srca_demo.field_entry WHERE entered_by_staff_id=ANY($1::text[])', [staffIds])).rows.map(row => row.field_entry_id);
      await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='field_entry' AND entity_id=ANY($1::text[])", [ids.map(String)]);
      await client.query('DELETE FROM srca_demo.field_entry_detail WHERE field_entry_id=ANY($1::bigint[])', [ids]);
      await client.query('DELETE FROM srca_demo.field_entry WHERE field_entry_id=ANY($1::bigint[]) AND entered_by_staff_id=ANY($2::text[])', [ids, staffIds]);
      await client.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id=ANY($1::text[])', [staffIds]);
      await client.query('DELETE FROM srca_demo.staff WHERE staff_id=ANY($1::text[])', [staffIds]);
      await client.query('COMMIT');
      console.log('Cleanup complete: only run-owned field/staff fixtures removed; server stopped.');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); await pool.end(); }
  }
}
main().catch(error => {
  // Assertion descriptions are safe; connection URIs/driver messages are not.
  console.error('Field browser check failed:', error.code || error.name || 'VALIDATION_FAILED');
  if (error.code === 'ERR_ASSERTION') console.error(error.message);
  process.exitCode = 1;
});
