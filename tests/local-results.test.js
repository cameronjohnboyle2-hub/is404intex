// API/database verification uses Node.js to check field submission/review and consent-gated public aggregates. Fixtures are test evidence, not proof of deployed services.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { Client } = require('pg');
const { randomUUID } = require('node:crypto');
require('dotenv').config({ quiet: true });

test('local field review feeds staff results and public counts without private data', async () => {
  const url = new URL(process.env.LOCAL_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  const db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query('BEGIN');
  const pool = {
    query: (...args) => db.query(...args),
    connect: async () => ({
      query: (sql, args) => db.query(({ BEGIN: 'SAVEPOINT route', COMMIT: 'RELEASE SAVEPOINT route', ROLLBACK: 'ROLLBACK TO SAVEPOINT route' })[sql] || sql, args),
      release() {},
    }),
  };
  let server;
  try {
    const staff = (await db.query("SELECT staff_id,staff_role FROM srca_demo.staff WHERE staff_access_active=true AND lower(trim(staff_role))='admin' LIMIT 1")).rows[0];
    assert.ok(staff, 'an existing active local admin is required');
    const submitter = (await db.query("SELECT staff_id,staff_role FROM srca_demo.staff WHERE staff_access_active=true AND lower(trim(staff_role)) IN ('editor','staff') LIMIT 1")).rows[0];
    assert.ok(submitter, 'an independent Editor submitter is required');
    const app = express();
    app.use('/api', require('../local-field')(express, pool, (req,res,next) => {
      if (req.headers['x-test-auth'] !== 'yes') return res.status(401).json({error:'Unauthorized'});
      req.localStaff = req.method === 'POST' ? submitter : staff; next();
    }, (req, origin) => origin === `http://${req.headers.host}`));
    server = await new Promise(resolve => { const s = app.listen(0,'127.0.0.1',()=>resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, method='GET', body, auth=true) => {
      const response = await fetch(base+'/api'+path,{method,headers:{ Origin:base,'Content-Type':'application/json',...(auth?{'x-test-auth':'yes'}:{}) },body:body===undefined?undefined:JSON.stringify(body)});
      return {status:response.status,body:response.status===204?null:await response.json()};
    };
    assert.equal((await call('/staff/public-results','GET',undefined,false)).status,401);
    const before = await call('/staff/public-results');
    assert.equal(before.status,200);
    const makeEntry = share => ({clientId:randomUUID(),type:'school_fee',title:'QA local result',community:'Private community marker',site:'Private site marker',visitDate:'2026-12-02',participantReference:'Private reference marker',notes:'Private note marker',amount:30,involvesChild:false,consent:{participant:true,guardian:false,publicShare:share},peopleInMedia:[],privateEvidence:[]});
    for (const share of [true,false]) {
      const entry = makeEntry(share);
      const created = await call('/staff/field-entries','POST',entry);
      assert.equal(created.status,201);
      const id = created.body.item.id;
      assert.equal((await call('/staff/field-entries','POST',entry)).status,200);
      assert.equal((await call('/staff/field-entries','POST',{...entry,title:'Changed'})).status,409);
      assert.equal((await call(`/staff/field-entries/${id}`,'PATCH',{status:'approved'})).status,204);
      assert.equal((await call(`/staff/field-entries/${id}`,'PATCH',{status:'approved'})).status,409);
      const results = await call('/staff/public-results');
      assert.equal(results.body.items.some(r=>r.id===id),share);
      const serialized = JSON.stringify(results.body);
      assert.ok(!serialized.includes('Private '));
      const audit = await db.query("SELECT action FROM srca_demo.audit_log WHERE entity_type='field_entry' AND entity_id=$1",[id]);
      assert.deepEqual(audit.rows.map(r=>r.action).sort(),['field_approved','field_submitted']);
    }
    const final = await call('/staff/public-results');
    assert.equal(final.body.items.length,before.body.items.length+1);
    const publicCounts = await call('/public/local-field-results');
    assert.equal(publicCounts.status,200);
    assert.ok(publicCounts.body.results.every(r=>Object.keys(r).sort().join(',')==='count,entry_type'));
  } finally {
    if (server) await new Promise(resolve=>server.close(resolve));
    await db.query('ROLLBACK');
    await db.end();
  }
});
