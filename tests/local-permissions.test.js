const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const path = require('node:path');
const { normalizeRole, permissionsForRole } = require('../local-permissions');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { Pool } = require('pg');

test('canonical permissions normalize aliases and never elevate unknown roles', () => {
  for (const [value, expected] of [[' admin ', 'Admin'], ['EDITOR', 'Editor'], ['Staff', 'Editor'], ['viewer', 'Viewer']]) assert.equal(normalizeRole(value), expected);
  for (const role of [undefined, null, '', 'owner', 'administrator', {}, 1]) {
    assert.equal(normalizeRole(role), null); assert.deepEqual(permissionsForRole(role), {});
  }
  const viewer = permissionsForRole('Viewer');
  assert.deepEqual(Object.keys(viewer).sort(), ['content.read','field.read','inquiry.read','results.read']);
  assert.deepEqual(permissionsForRole('Staff'), permissionsForRole('Editor'));
  for (const role of ['Viewer', 'Editor']) {
    assert.equal(permissionsForRole(role)['inquiry.update'], undefined);
    assert.equal(permissionsForRole(role)['inquiry.export'], undefined);
  }
  const copy = permissionsForRole('Viewer'); copy['inquiry.export'] = true;
  assert.equal(permissionsForRole('Viewer')['inquiry.export'], undefined);
});

test('HTTP permissions enforce Viewer, Editor, inactive and unknown database roles', { timeout: 30000 }, async t => {
  const url = new URL(process.env.LOCAL_DATABASE_URL);
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname));
  const pool = new Pool({ connectionString: url.toString() });
  const prefix = `permissions-qa-${randomUUID()}`;
  const fixtures = ['Viewer','Editor','Unknown','Inactive'].map(role => ({ id: `${prefix}-${role}`, email: `${prefix}-${role.toLowerCase()}@example.invalid`, role: role === 'Inactive' ? 'Viewer' : role, active: role !== 'Inactive' }));
  let child; let output = '';
  try {
    const password = randomBytes(24).toString('hex'); const hashes = {};
    for (const fixture of fixtures) {
      await pool.query('INSERT INTO srca_demo.staff (staff_id,staff_first_name,staff_email,staff_role,staff_access_active) VALUES ($1,$2,$3,$4,$5)', [fixture.id,'Fictional permission QA',fixture.email,fixture.role,fixture.active]);
      const salt = randomBytes(16); hashes[fixture.email] = { salt: salt.toString('hex'), hash: scryptSync(password,salt,64).toString('hex') };
    }
    const probe = net.createServer(); probe.listen(0,'127.0.0.1'); await once(probe,'listening');
    const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
    const origin = `http://127.0.0.1:${port}`;
    function request(route, { method='GET', body, cookie }={}) {
      return new Promise((resolve,reject) => {
        const req=http.request(origin+route,{method,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})}},res=>{
          let text='';res.on('data',chunk=>{text+=chunk;});res.on('end',()=>{let json;try{json=JSON.parse(text);}catch{}resolve({status:res.statusCode,headers:res.headers,json,text});});
        });req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
      });
    }
    child=spawn(process.execPath,['server.js','--local-http'],{cwd:path.join(__dirname,'..'),env:{...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),ENABLE_LOCAL_STAFF_AUTH:'true',ENABLE_LOCAL_INQUIRIES:'true',STAFF_PASSWORD_HASHES:JSON.stringify(hashes),GOOGLE_CLIENT_ID:'',FACEBOOK_APP_ID:'',FACEBOOK_APP_SECRET:''},stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{output+=chunk;});
    for(let n=0;n<100&&!output.includes('server listening');n++){if(child.exitCode!==null)throw new Error(output);await new Promise(resolve=>setTimeout(resolve,50));}
    assert.ok(output.includes('server listening'),output);
    const cookies={};
    for(const fixture of fixtures){
      const response=await request('/auth/password',{method:'POST',body:{email:fixture.email,password}});
      if(!fixture.active||fixture.role==='Unknown'){assert.equal(response.status,403);assert.equal(response.headers['set-cookie'],undefined);continue;}
      assert.equal(response.status,200);cookies[fixture.role]=response.headers['set-cookie'][0].split(';')[0];
    }
    const reads=['/api/staff/inquiries','/api/staff/field-entries','/api/staff/content','/api/staff/media','/api/staff/public-results'];
    await t.test('Viewer can read collections and receives read-only capabilities',async()=>{
      const session=await request('/auth/me',{cookie:cookies.Viewer});assert.equal(session.json.role,'Viewer');assert.deepEqual(session.json.capabilities,permissionsForRole('Viewer'));
      for(const route of reads)assert.equal((await request(route,{cookie:cookies.Viewer})).status,200,route);
    });
    const content=(await request('/api/staff/content',{cookie:cookies.Viewer})).json.items[0];assert.ok(content,'Existing supported content required');
    await t.test('Viewer mutations and restricted inquiry operations are denied',async()=>{
      const mutations=[
        ['/api/staff/field-entries','POST',{}],['/api/staff/field-entries/0','PATCH',{status:'approved'}],
        ...['save','publish','withdraw'].map(action=>[`/api/staff/content/${encodeURIComponent(content.id)}`,'PATCH',{action,body:''}]),
        ...['story','photo'].flatMap(kind=>['review','publish','withdraw'].map(action=>[`/api/staff/media/${kind}/${action}`,'POST',{confirmed:false}])),
        ['/api/staff/inquiries-export','GET'],['/api/staff/assignable-staff','GET'],['/api/staff/inquiries/absent/notifications','GET'],
        ['/api/staff/inquiries/absent/assign','POST',{staffId:'absent'}],['/api/staff/inquiries/absent','PATCH',{status:'responded'}],
      ];
      for(const [route,method,body]of mutations)assert.equal((await request(route,{method,body,cookie:cookies.Viewer})).status,403,`${method} ${route}`);
    });
    await t.test('Editor reaches validation and exports only assigned inquiries',async()=>{
      const session=await request('/auth/me',{cookie:cookies.Editor});assert.equal(session.json.role,'Editor');assert.deepEqual(session.json.capabilities,permissionsForRole('Editor'));
      for(const route of reads)assert.equal((await request(route,{cookie:cookies.Editor})).status,200,route);
      for(const [route,method,body]of [
        ['/api/staff/field-entries','POST',{}],

      ])assert.equal((await request(route,{method,body,cookie:cookies.Editor})).status,400,route);
      assert.equal((await request(`/api/staff/content/${encodeURIComponent(content.id)}`,{method:'PATCH',body:{action:'save',body:'Editor cannot edit public copy'},cookie:cookies.Editor})).status,403);
      assert.equal((await request('/api/staff/assignable-staff',{cookie:cookies.Editor})).status,403);
      assert.equal((await request('/api/staff/field-entries/not-numeric',{method:'PATCH',body:{},cookie:cookies.Editor})).status,403);
      assert.equal((await request('/api/staff/media/story/review',{method:'POST',body:{confirmed:true},cookie:cookies.Editor})).status,403);
      const csv=await request('/api/staff/inquiries-export',{cookie:cookies.Editor});
      assert.equal(csv.status,403,'Only an Admin may download the CSV');
      assert.equal((await request('/api/staff/inquiries/absent/assign',{method:'POST',body:{staffId:'absent'},cookie:cookies.Editor})).status,403);
      assert.equal((await request('/api/staff/inquiries/absent',{method:'PATCH',body:{status:'responded'},cookie:cookies.Editor})).status,404);
    });
    await t.test('unknown role grants no capabilities or collection access; deactivation revokes an existing session',async()=>{
      const editor=fixtures.find(x=>x.role==='Editor');await pool.query("UPDATE srca_demo.staff SET staff_role='Unknown' WHERE staff_id=$1",[editor.id]);
      const session=await request('/auth/me',{cookie:cookies.Editor});assert.deepEqual(session.json.capabilities,{});assert.equal(session.json.role,'Unrecognized');
      for(const route of reads)assert.equal((await request(route,{cookie:cookies.Editor})).status,403,route);
      const viewer=fixtures.find(x=>x.role==='Viewer'&&x.active);await pool.query('UPDATE srca_demo.staff SET staff_access_active=false WHERE staff_id=$1',[viewer.id]);
      assert.equal((await request('/auth/me',{cookie:cookies.Viewer})).status,401);
      assert.equal((await request('/api/staff/content',{cookie:cookies.Viewer})).status,401);
    });
  } finally {
    if(child&&child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill('SIGTERM');await exit;}
    // Sign-ins are now logged, so this test's fictional staff have audit rows that must go first.
    for(const fixture of fixtures)await pool.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id=$1',[fixture.id]);
    for(const fixture of fixtures)await pool.query('DELETE FROM srca_demo.staff WHERE staff_id=$1 AND staff_email=$2',[fixture.id,fixture.email]);
    await pool.end();
  }
});
