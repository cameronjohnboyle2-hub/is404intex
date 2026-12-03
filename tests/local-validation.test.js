// API/database verification uses Node.js to check staff-account field validation and rollback when credential persistence fails. Fixtures are test evidence, not proof of deployed services.
// Verify a failed second database write rolls back the first staff INSERT.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
require('dotenv').config({quiet:true});
const { createPool } = require('../database/connection');
const { errorHandler } = require('../api-errors');

test('staff validation identifies fields and a credential-write failure leaves no partial account', async () => {
  const pool=createPool({target:'local',localOnly:true}); let server;
  const token=randomUUID();
  const email=`validation-qa-${token}@example.invalid`;
  const adminId='validation-admin-'+token;
  try {
    await pool.query("INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional validation Admin','Admin',true)",[adminId]);
    const admin={staff_id:adminId,staff_role:'Admin'};
    const failingPool={query:pool.query.bind(pool),connect:async()=>{
      const client=await pool.connect();
      return {release:()=>client.release(),query:(sql,params)=>{
        if(sql.includes('INSERT INTO srca_demo.staff_login_credentials'))throw Object.assign(new Error('PRIVATE credential database details'),{code:'ECONNRESET'});
        return client.query(sql,params);
      }};
    }};
    const app=express();app.use('/api',require('../staff-management')(express,failingPool,
      (req,_res,next)=>{req.localStaff=admin;next();},()=>true,()=>{}));app.use(errorHandler);
    server=app.listen(0,'127.0.0.1');await once(server,'listening');
    const base=`http://127.0.0.1:${server.address().port}/api/staff/users`;
    const post=body=>fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const invalid=await post({});assert.equal(invalid.status,400);
    const fields=(await invalid.json()).fields;
    for(const name of ['firstName','email','role','password'])assert(fields[name]);
    const failed=await post({firstName:'Fictional',lastName:'QA',email,role:'Viewer',password:'Fictional-password-2026',active:true});
    assert.equal(failed.status,503);const result=await failed.text();
    assert.equal(JSON.parse(result).code,'SERVICE_UNAVAILABLE');assert(!result.includes('PRIVATE'));
    assert.equal((await pool.query('SELECT staff_id FROM srca_demo.staff WHERE staff_email=$1',[email])).rowCount,0);
  } finally {if(server)await new Promise(resolve=>server.close(resolve));await pool.query('DELETE FROM srca_demo.staff WHERE staff_id=$1',[adminId]);await pool.end();}
});
