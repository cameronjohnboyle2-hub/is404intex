// Local Express router -> selected PostgreSQL target. All writes roll back.
// Run the default local check before opting into --supabase. Never resets data.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createPool } = require('../database/connection');
const { errorHandler } = require('../api-errors');

let stage = 'configuration';
async function main() {
  assert(process.argv.slice(2).every(arg => arg === '--supabase'), 'Only --supabase is supported.');
  const target = process.argv.includes('--supabase') ? 'supabase' : 'local';
  const pool = createPool({ target });
  let db, server;
  const marker = 'draft-check-' + randomUUID();
  try {
    db = await pool.connect();
    await db.query('BEGIN');
    await db.query("SET LOCAL lock_timeout = '5s'");
    await db.query("SET LOCAL statement_timeout = '15s'");
    const original = (await db.query("SELECT * FROM srca_demo.content WHERE content_id='simple-site-home-hero'")).rows;
    await db.query(`INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active)
      VALUES ($1,'Fictional draft verification','Admin',true)`, [marker]);
    const adapter = {
      query: (sql, args) => db.query(sql, args),
      connect: async () => ({ release() {}, query(sql, args) {
        if (sql === 'BEGIN') return db.query('SAVEPOINT website_draft_request');
        if (sql === 'COMMIT') return db.query('RELEASE SAVEPOINT website_draft_request');
        if (sql === 'ROLLBACK') return db.query('ROLLBACK TO SAVEPOINT website_draft_request');
        return db.query(sql, args);
      } }),
    };
    const app = express();
    app.use('/api', require('../simple-site-content')(express, adapter, (req, res, next) => {
      if (!req.get('x-fixture-role')) return res.sendStatus(401);
      req.localStaff = { staff_id: marker, staff_role: req.get('x-fixture-role') };
      next();
    }, (req, origin) => origin === `http://${req.headers.host}`));
    app.use('/api', require('../local-content')(express, adapter, (req, res, next) => {
      req.localStaff = { staff_id: marker, staff_role: req.get('x-fixture-role') };
      next();
    }, (req, origin) => origin === `http://${req.headers.host}`));
    app.use(errorHandler);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function request(route, method = 'GET', body, role = 'Admin', foreign = false) {
      const response = await fetch(base + route, {
        method, headers: { 'x-fixture-role': role, Origin: foreign ? 'https://foreign.invalid' : base.replace('/api', ''),
          ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
      });
      return { status: response.status, json: await response.json() };
    }
    const section = result => result.pages.find(page => page.key === 'home').sections.find(value => value.key === 'hero');
    stage = 'read staff configuration';
    const staffBefore = await request('/staff/site-content');
    assert.equal(staffBefore.status, 200);
    const initial = section(staffBefore.json);
    const publicBefore = section((await request('/public/site-content')).json);
    const draft = { action: 'save_draft', title: marker + ' title', body: marker + ' private body', expectedRevision: initial.revision };
    assert.equal((await request('/staff/site-content/home/hero', 'PATCH', draft, 'Editor')).status, 403);
    assert.equal((await request('/staff/site-content/home/hero', 'PATCH', draft, 'Admin', true)).status, 403);
    stage = 'save private draft';
    const saved = await request('/staff/site-content/home/hero', 'PATCH', draft);
    assert.equal(saved.status, 200);
    const staffDraft = section((await request('/staff/site-content')).json);
    assert.deepEqual(staffDraft.draft, { title: draft.title, body: draft.body });
    assert.equal(staffDraft.hasDraft, true);
    const legacy = await request('/staff/content');
    assert.equal(legacy.status, 200);
    assert(!legacy.json.items.some(item => item.id.startsWith('simple-site-')),
      'Legacy editor must not read versioned fixed-section drafts.');
    assert.equal((await request('/staff/content/simple-site-home-hero', 'PATCH', { action: 'publish' })).status, 404,
      'Legacy publish must not copy a JSON draft envelope into public text.');
    assert.equal(JSON.stringify(section((await request('/public/site-content')).json)), JSON.stringify(publicBefore), 'Draft must not change public copy or revision.');
    const publicJson = JSON.stringify((await request('/public/site-content')).json);
    assert(!publicJson.includes(marker), 'Public feed must not contain the private draft.');
    const stored = (await db.query("SELECT content_draft_text FROM srca_demo.content WHERE content_id='simple-site-home-hero'")).rows[0];
    assert(stored.content_draft_text.includes(draft.body), 'Draft persisted in the selected PostgreSQL target.');
    assert.equal((await request('/staff/site-content/home/hero', 'PATCH', draft)).status, 409, 'Stale revision cannot overwrite a newer save.');
    stage = 'publish saved draft';
    const published = await request('/staff/site-content/home/hero', 'PATCH', { ...draft, action: 'publish', expectedRevision: staffDraft.revision });
    assert.equal(published.status, 200);
    const live = section((await request('/public/site-content')).json);
    assert.equal(live.title, draft.title); assert.equal(live.body, draft.body);
    assert.equal(section((await request('/staff/site-content')).json).hasDraft, false);
    await db.query('ROLLBACK');
    const after = (await db.query("SELECT * FROM srca_demo.content WHERE content_id='simple-site-home-hero'")).rows;
    assert.deepEqual(after, original, 'Original content restored exactly by rollback.');
    assert.equal((await db.query('SELECT 1 FROM srca_demo.staff WHERE staff_id=$1', [marker])).rowCount, 0);
    console.log(`PASS ${target}: private draft persistence, role/origin denial, public isolation, stale revision, explicit publication and exact rollback.`);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (db) { await db.query('ROLLBACK').catch(() => {}); db.release(); }
    await pool.end();
  }
}
main().catch(error => {
  console.error('Website draft verification failed during ' + stage + ':', error.code || error.name || 'VALIDATION_FAILED');
  if (error.code === 'ERR_ASSERTION') console.error(error.message);
  process.exitCode = 1;
});
