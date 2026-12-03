// API/database verification uses Node.js to check idempotent inquiry retry handling against local PostgreSQL. Fixtures are test evidence, not proof of deployed services.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
require('dotenv').config({quiet:true});
const { createPool } = require('../database/connection');
const { localInquiryRouter } = require('../local-inquiries');

test('inquiry retries create one record, survive a server restart and reject changed payloads', async () => {
  const pool = createPool({target:'local',localOnly:true});
  const id = randomUUID(); const email = `retry-qa-${id}@example.invalid`;
  let server; let origin;
  async function start() {
    const app = express(); app.use('/api',localInquiryRouter(express,{pool}));
    server = app.listen(0,'127.0.0.1'); await once(server,'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  }
  const payload = {requestId:id,contact:{name:'Fictional retry QA',email,phone:''},organization:'',location:'',
    supportInterests:['volunteer'],givingRange:'',program:'',message:'Original fictional inquiry',consentToContact:true};
  const submit = body => fetch(origin+'/api/inquiries',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
  try {
    await start();
    const results=await Promise.all([submit(payload),submit(payload)]);
    assert.deepEqual(results.map(response=>response.status),[201,201]);
    assert.equal((await pool.query('SELECT * FROM srca_demo.inquiry WHERE inquiry_email=$1',[email])).rowCount,1);
    assert.equal((await pool.query('SELECT * FROM srca_demo.local_notification_outbox WHERE inquiry_id=$1',[id])).rowCount,1);
    await new Promise(resolve=>server.close(resolve)); await start();
    const retried=await submit(payload);assert.equal(retried.status,201);assert.equal((await retried.json()).id,id);
    const changed=await submit({...payload,message:'Changed fictional inquiry'});assert.equal(changed.status,409);
    assert.equal((await pool.query('SELECT inquiry_message FROM srca_demo.inquiry WHERE inquiry_id=$1',[id])).rows[0].inquiry_message,payload.message);
    assert.equal((await pool.query("SELECT * FROM srca_demo.audit_log WHERE entity_type='inquiry' AND entity_id=$1 AND action='inquiry_submission'",[id])).rowCount,1);
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const own=await client.query('SELECT inquiry_id FROM srca_demo.inquiry WHERE inquiry_id=$1 AND inquiry_email=$2',[id,email]);
      if(own.rowCount){
        await client.query("DELETE FROM srca_demo.audit_log WHERE entity_type='inquiry' AND entity_id=$1",[id]);
        await client.query('DELETE FROM srca_demo.local_notification_outbox WHERE inquiry_id=$1',[id]);
        await client.query('DELETE FROM srca_demo.inquiry_support_interest WHERE inquiry_id=$1',[id]);
        await client.query('DELETE FROM srca_demo.inquiry WHERE inquiry_id=$1 AND inquiry_email=$2',[id,email]);
      }
      await client.query('COMMIT');
    } catch(error){await client.query('ROLLBACK');throw error;}
    finally{client.release();await pool.end();}
  }
});
