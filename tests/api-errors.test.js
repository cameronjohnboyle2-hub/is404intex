// API/database verification uses Node.js to check safe API status/error mapping and malformed-request handling. Fixtures are test evidence, not proof of deployed services.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { sendError, databaseError, recordId, errorHandler } = require('../api-errors');

test('HTTP errors stay JSON, reject bad IDs and never echo private request/error details', async () => {
  const app = express();
  app.use(express.json({ limit: '128b' }));
  app.post('/record/:id', recordId(), (req,res) => sendError(res,404,'Record not found.'));
  app.get('/field/:id', recordId('id',true), (_req,res) => res.json({ valid: true }));
  app.get('/failure/:code', (req,res) => databaseError(res, {
    code: req.params.code, constraint: 'staff_email_unique', message: 'PRIVATE DATABASE PASSWORD SQL',
  }, 'Save is unavailable.'));
  app.get('/unexpected', () => { throw new Error('PRIVATE CONNECTION URI'); });
  app.use(errorHandler);
  const server = app.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  async function check(path, expected, code, options) {
    const response = await fetch(base + path, options); const text = await response.text();
    assert.equal(response.status,expected); assert.match(response.headers.get('content-type'), /application\/json/);
    const body = JSON.parse(text); assert.equal(body.code,code); assert.equal(typeof body.error,'string');
    assert(!/PRIVATE|password_salt|stack|SELECT|INSERT/.test(text));
    return body;
  }
  try {
    await check('/record/bad%20id',400,'VALIDATION_ERROR',{method:'POST'});
    await check('/field/9223372036854775808',400,'VALIDATION_ERROR');
    await check('/field/0',400,'VALIDATION_ERROR');
    await check('/record/missing',404,'NOT_FOUND',{method:'POST'});
    await check('/record/ST1',400,'VALIDATION_ERROR',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"password":"PRIVATE"'});
    await check('/record/ST1',413,'REQUEST_TOO_LARGE',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:'PRIVATE'.repeat(100)})});
    const duplicate = await check('/failure/23505',409,'CONFLICT'); assert(duplicate.fields.email);
    await check('/failure/23503',409,'CONFLICT');
    await check('/failure/40P01',409,'CONFLICT');
    await check('/failure/22P02',400,'VALIDATION_ERROR');
    await check('/failure/ECONNRESET',503,'SERVICE_UNAVAILABLE');
    await check('/unexpected',500,'SERVER_ERROR');
  } finally { await new Promise(resolve => server.close(resolve)); }
});
