// API/database verification uses Node.js to check inquiry persistence, validation and transaction behavior using a disposable local PostgreSQL schema. Fixtures are test evidence, not proof of deployed services.
// Run locally: node --test test/inquiries.integration.test.js
// Every write is contained in one outer transaction, rolled back on completion.
require('dotenv').config();
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const express = require('express');
const { Client } = require('pg');
const { localInquiryRouter } = require('../local-inquiries');

test('public inquiry persists atomically, rejects invalid requests, and limits abuse', async (t) => {
  const url = new URL(process.env.LOCAL_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Tests require local PostgreSQL');
  assert.notEqual(process.env.NODE_ENV, 'production');
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    try { await client.query('ROLLBACK'); } finally { await client.end(); }
  });
  await client.query('BEGIN');
  let failOutbox = false;
  const transactionalClient = {
    async query(sql, params) {
      if (sql === 'BEGIN') return client.query('SAVEPOINT inquiry_request');
      if (sql === 'COMMIT') return client.query('RELEASE SAVEPOINT inquiry_request');
      if (sql === 'ROLLBACK') return client.query('ROLLBACK TO SAVEPOINT inquiry_request');
      if (failOutbox && sql.includes('INSERT INTO srca_demo.local_notification_outbox')) throw new Error('Intentional outbox failure');
      return client.query(sql, params);
    },
    release() {},
  };
  const app = express();
  app.use('/api', localInquiryRouter(express, {
    pool: { query: (...args) => client.query(...args), connect: async () => transactionalClient },
  }));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const token = randomUUID();
  const payload = {
    contact: { name: `Local QA ${token}`, email: `${token}@example.invalid`, phone: '+677 000000' },
    organization: 'Fictional QA', location: 'Local test', supportInterests: ['university', 'mentor'],
    givingRange: 'discuss', program: 'education', message: `Inquiry QA ${token}`, consentToContact: true,
  };
  const submit = (body, requestOrigin = origin) => fetch(`${origin}/api/inquiries`, {
    method: 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await submit(payload, 'http://external.invalid')).status, 403);
  assert.equal((await submit({ ...payload, consentToContact: false })).status, 400);
  assert.equal((await submit({ ...payload, supportInterests: ['mentor', 'mentor'] })).status, 400);
  const response = await submit(payload);
  assert.equal(response.status, 201);
  const { id } = await response.json();
  const { rows: [saved] } = await client.query('SELECT * FROM srca_demo.inquiry WHERE inquiry_id = $1', [id]);
  assert.equal(saved.first_name, payload.contact.name);
  assert.equal(saved.inquiry_email, payload.contact.email);
  assert.equal(saved.inquiry_contact_consent, true);
  assert.ok(saved.inquiry_contact_consented_at);
  assert.match(saved.inquiry_message, /Giving range: prefers to discuss/);
  assert.equal(saved.inquiry_acknowledgment_sent_at, null);
  const interests = await client.query('SELECT inquiry_support_interest FROM srca_demo.inquiry_support_interest WHERE inquiry_id = $1 ORDER BY support_interest_number', [id]);
  assert.deepEqual(interests.rows.map((row) => row.inquiry_support_interest), payload.supportInterests);
  const outbox = await client.query('SELECT * FROM srca_demo.local_notification_outbox WHERE inquiry_id = $1', [id]);
  assert.equal(outbox.rowCount, 1);
  assert.equal(outbox.rows[0].delivery_status, 'local_preview');
  failOutbox = true;
  const failedEmail = `${randomUUID()}@example.invalid`;
  assert.equal((await submit({ ...payload, contact: { ...payload.contact, email: failedEmail } })).status, 503);
  assert.equal((await client.query('SELECT inquiry_id FROM srca_demo.inquiry WHERE inquiry_email = $1', [failedEmail])).rowCount, 0);
  failOutbox = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    assert.equal((await submit({})).status, 400);
  }
  const limited = await submit(payload);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});
