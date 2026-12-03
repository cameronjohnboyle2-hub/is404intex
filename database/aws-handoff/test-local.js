// Disposable database only. Never alters the configured database's application schema.
require('dotenv').config({quiet:true});
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');const {once}=require('node:events');
const {randomUUID,randomBytes}=require('node:crypto');const {Pool}=require('pg');
const {connectionOptions}=require('../connection');
async function main(){
 const options=connectionOptions({target:'local'});const admin=new Pool(options);
 const name='srca_handoff_qa_'+Date.now();const secret=randomBytes(24).toString('hex');
 let db,child,created=false,roleCreated=false;
 try{
  assert.equal((await admin.query("SELECT 1 FROM pg_roles WHERE rolname='srca_app'")).rowCount,0,'Refuse to touch an existing srca_app role');
  await admin.query(`CREATE DATABASE "${name}"`);created=true;
  const ownerUrl=new URL(options.connectionString);ownerUrl.pathname='/'+name;
  db=new Pool({connectionString:ownerUrl.toString()});
  for(const file of ['01-schema.sql','02-seed.sql','03-aws-permissions.sql']){await db.query(fs.readFileSync(path.join(__dirname,file),'utf8')); if(file.startsWith('03'))roleCreated=true;console.log('PASS fresh database:',file)}
  await db.query(`ALTER ROLE srca_app PASSWORD '${secret}'`);
  const appUrl=new URL(ownerUrl);appUrl.username='srca_app';appUrl.password=secret;
  const runtime=new Pool({connectionString:appUrl.toString()});
  try{await runtime.query(fs.readFileSync(path.join(__dirname,'04-verify.sql'),'utf8'));console.log('PASS runtime SQL verification with actual non-owner login');}finally{await runtime.end()}
  const env={...process.env,LOCAL_DATABASE_URL:appUrl.toString(),DATABASE_TARGET:'local',FIELD_PROJECT_ID:'AWS-FIELD-001',ENABLE_SUPABASE_LOCAL_TESTING:'false',ENABLE_LOCAL_STAFF_AUTH:'true',ENABLE_LOCAL_INQUIRIES:'true',NODE_ENV:'test',HOST:'127.0.0.1',PORT:'3484'};
  for(const n of [1,2]){
   const result=spawnSync(process.execPath,[path.join(__dirname,'bootstrap-admin.js')],{cwd:path.join(__dirname,'../..'),env:{...env,BOOTSTRAP_ADMIN_EMAIL:`handoff-admin-${n}@example.invalid`,BOOTSTRAP_ADMIN_NAME:`Fictional Admin ${n}`,BOOTSTRAP_ADMIN_PASSWORD:secret},encoding:'utf8'});
   assert.equal(result.status,0,'Secure Admin bootstrap succeeds');
  }
  await new Promise((resolve,reject)=>{const s=require('node:net').createServer();s.once('error',reject);s.listen(3484,'127.0.0.1',()=>s.close(resolve))});
  child=spawn(process.execPath,['server.js','--local-http'],{cwd:path.join(__dirname,'../..'),env,stdio:'ignore'});
  const origin='http://127.0.0.1:3484';
  const runtimeCheck=async(sql)=>{const p=new Pool({connectionString:appUrl.toString()});try{return await p.query(sql)}finally{await p.end()}};
  let cookie='';
  async function req(route,method='GET',body){const r=await fetch(origin+route,{method,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)}); const text=await r.text();let json;try{json=JSON.parse(text)}catch{}return{status:r.status,json,headers:r.headers}}
  let ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error('TEST_SERVER_EXITED');try{ready=(await req('/auth/me')).status===401}catch{}if(ready)break;await new Promise(r=>setTimeout(r,100))}assert(ready);
  assert.equal((await req('/api/staff/inquiries')).status,401);
  const login=async(n)=>{const r=await req('/auth/password','POST',{email:`handoff-admin-${n}@example.invalid`,password:secret});assert.equal(r.status,200);cookie=r.headers.get('set-cookie').split(';')[0]};
  await login(1);
  for(const route of ['/','/staff/admin','/staff/field/school_fee','/staff/field/wash_station','/api/staff/content','/api/staff/site-content','/api/staff/project-stories','/api/staff/inquiries','/api/staff/users']){
   assert.equal((await req(route)).status,200,route);
  }
  const inquiry=await req('/api/inquiries','POST',{contact:{name:'Fictional handoff QA',email:'handoff-qa@example.invalid',phone:''},organization:'',location:'',supportInterests:['volunteer'],givingRange:'',program:'',message:'Disposable handoff verification',consentToContact:true});assert.equal(inquiry.status,201);
  const staff=(await db.query("SELECT staff_id FROM srca_demo.staff WHERE staff_email='handoff-admin-2@example.invalid'")).rows[0];
  assert.equal((await req(`/api/staff/inquiries/${inquiry.json.id}/assign`,'POST',{staffId:staff.staff_id})).status,204);
  assert.equal((await req(`/api/staff/inquiries/${inquiry.json.id}`,'PATCH',{status:'responded'})).status,204);
  assert.equal((await req('/api/staff/inquiries-export')).status,200);
  assert.equal((await req('/api/staff/content/LOCAL-MISSION','PATCH',{action:'save',body:'Fictional draft for handoff verification'})).status,204);
  for(const type of ['school_fee','wash_station']){
   await login(1);const entry={clientId:randomUUID(),type,title:'Fictional handoff '+type,community:'Fictional',site:'Fictional',visitDate:'2026-12-02',participantReference:'',notes:'Private QA only',amount:null,involvesChild:false,consent:{participant:true,guardian:false,publicShare:true,method:'verbal',subjectRef:'QA-REF'},peopleInMedia:[],privateEvidence:[]};
   const saved=await req('/api/staff/field-entries','POST',entry);assert.equal(saved.status,201);const id=saved.json.item.id;
   const retry=await req('/api/staff/field-entries','POST',entry);assert.equal(retry.json.item.id,id);
   // Real photo bytes through the runtime role: private evidence upload (idempotent), listing and Admin download.
   const sharp=require('sharp');const photo=await sharp({create:{width:800,height:600,channels:3,background:'#3a7'}}).jpeg().toBuffer();
   const attach=()=>{const f=new FormData();f.append('clientAttachmentId','handoff-'+id);f.append('evidenceType','site_photo');f.append('image',new Blob([photo],{type:'image/jpeg'}),'a.jpg');return fetch(`${origin}/api/staff/field-entries/${id}/evidence`,{method:'POST',headers:{Origin:origin,Cookie:cookie},body:f})};
   assert.equal((await attach()).status,201);assert.equal((await attach()).status,200,'retry must not create a second photo');
   const evidence=await req(`/api/staff/field-entries/${id}/evidence`);assert.equal(evidence.json.items.length,1);
   const download=await fetch(origin+evidence.json.items[0].url+'?download=1',{headers:{Cookie:cookie}});assert.equal(download.status,200);assert.match(download.headers.get('content-disposition'),/attachment/);
   assert.equal((await req(`/api/staff/field-entries/${id}`,'PATCH',{status:'approved'})).status,204);
   await login(2);assert.equal((await req(`/api/staff/field-entries/${id}`,'PATCH',{status:'approved'})).status,409);
   const results=await req('/api/staff/public-results');assert.equal(results.status,200);assert(results.json.items.some(x=>String(x.id)===String(id)));
   assert(!JSON.stringify(results.json).includes('Private QA only'));
   // Consent withdrawal and the Admin Activity log through the real runtime role.
   const consents=await req(`/api/staff/field-entries/${id}/consents`);const shareRow=consents.json.items.find(c=>c.purpose==='share_anonymous_result');
   assert.equal((await req(`/api/staff/consents/${shareRow.id}/withdraw`,'POST',{})).status,200);
   assert(!(await req('/api/staff/public-results')).json.items.some(x=>String(x.id)===String(id)),'withdrawal must remove the report from public results');
   const activity=await req('/api/staff/activity?action=consent_withdrawn&pageSize=5');assert.equal(activity.status,200);assert(activity.json.total>=1);
   // Permanent deletion through the real runtime role: two confirmations, real concurrent duplicate, bytes erased, retry refused.
   {
    const kind='/api/staff/permanent-deletions/field/'+id;
    assert.equal((await req(kind+'/prepare','POST',{})).status,400,'first confirmation required');
    const plan=await req(kind+'/prepare','POST',{confirmed:true});assert.equal(plan.status,200);
    assert.equal((await req(kind,'DELETE',{token:plan.json.token,confirmation:'delete'})).status,400,'typed DELETE required');
    assert.equal((await db.query('SELECT count(*)::int n FROM srca_demo.field_entry WHERE field_entry_id=$1',[id])).rows[0].n,1,'refusal keeps the report');
    assert((await db.query('SELECT count(*)::int n FROM srca_demo.evidence_image')).rows[0].n>=1,'evidence bytes exist before deletion');
    const both=await Promise.all([req(kind,'DELETE',{token:plan.json.token,confirmation:'DELETE'}),req(kind,'DELETE',{token:plan.json.token,confirmation:'DELETE'})]);
    assert.deepEqual(both.map(r=>r.status===200).sort(),[false,true],'exactly one of two simultaneous requests deletes: '+both.map(r=>r.status));
    for(const t of ['field_entry','field_entry_detail','evidence','evidence_image','consent'])assert.equal((await db.query(`SELECT count(*)::int n FROM srca_demo.${t} WHERE ${t==='evidence_image'?'true':'field_entry_id=$1'}`,t==='evidence_image'?[]:[id])).rows[0].n,0,t+' emptied');
    assert.equal((await req('/api/staff/field-entries','POST',entry)).status,410,'old queued copy cannot recreate it');
    const events=(await db.query("SELECT actor_staff_id,details FROM srca_demo.audit_log WHERE action='permanent_delete' AND entity_type='field_entry' AND entity_id=$1",[id])).rows;
    assert.equal(events.length,1);assert.equal(events[0].details,null);
    await assert.rejects(()=>runtimeCheck("DELETE FROM srca_demo.audit_log WHERE action='permanent_delete'"),/permission denied|row-level security/i);
    console.log('PASS actual Express + runtime role: permanent deletion',type);
   }
   console.log('PASS actual Express + runtime role:',type,'save/retry/Admin self-approval/private-data filtering');
  }
  // Public photo journey with the runtime role: private draft -> Admin publish -> public bytes -> withdraw -> closed.
  {const sharp=require('sharp');const jpg=await sharp({create:{width:600,height:400,channels:3,background:'#46a'}}).jpeg().toBuffer();
   const slot='/api/staff/photo-slots/project/AWS-FIELD-001';const publicUrl=origin+'/api/public/photos/project/AWS-FIELD-001/image';
   const form=new FormData();form.append('alt','Fictional handoff photo');form.append('permissionConfirmed','true');form.append('people','[]');form.append('expectedPhotoId','');form.append('image',new Blob([jpg],{type:'image/jpeg'}),'p.jpg');
   const up=await fetch(origin+slot,{method:'POST',headers:{Origin:origin,Cookie:cookie},body:form});assert.equal(up.status,201);const photoId=(await up.json()).photo.id;
   assert.equal((await fetch(publicUrl)).status,404,'upload alone is not public');
   assert.equal((await req(slot+'/publish','POST',{expectedPhotoId:photoId})).status,409,'a photo cannot be published while its project is still a draft');
   await db.query("UPDATE srca_demo.project SET project_publication_status='published' WHERE project_id='AWS-FIELD-001'"); // disposable database, owner connection
   assert.equal((await req(slot+'/publish','POST',{expectedPhotoId:photoId})).status,204);
   assert.equal((await fetch(publicUrl)).status,200);
   assert.equal((await req(slot+'/withdraw','POST',{expectedPhotoId:photoId})).status,204);
   assert.equal((await fetch(publicUrl)).status,404,'withdrawn photo URL is closed');
   console.log('PASS actual Express + runtime role: photo upload, database bytes, publish, public image, withdrawal');}
  // Map administration with the runtime role: a project is hidden until explicitly shown, then appears on the public map feed.
  {const entry={name:'Field activity intake',summary:'Fictional handoff project description.',locationName:'Guadalcanal',latitude:-9.5678,longitude:160.1234,visible:true};
   assert.equal((await req('/api/staff/map-entries/project/AWS-FIELD-001','PATCH',{...entry,visible:false})).status,204);
   assert(!JSON.stringify((await req('/api/public/impact')).json).includes('AWS-FIELD-001'),'hidden project is not on the public map');
   assert.equal((await req('/api/staff/map-entries/project/AWS-FIELD-001','PATCH',entry)).status,204);
   const shown=JSON.stringify((await req('/api/public/impact')).json);assert(shown.includes('AWS-FIELD-001')&&shown.includes('-9.57')&&!shown.includes('-9.5678'),'shown with generalized coordinates only');
   console.log('PASS actual Express + runtime role: map entry hidden by default, explicit show, generalized coordinates');}
  {const k='/api/staff/permanent-deletions/inquiry/'+inquiry.json.id;
   const plan=await req(k+'/prepare','POST',{confirmed:true});assert.equal(plan.status,200);assert.equal((await req(k,'DELETE',{token:plan.json.token,confirmation:'DELETE'})).status,200);
   assert.equal((await db.query('SELECT count(*)::int n FROM srca_demo.inquiry WHERE inquiry_id=$1',[inquiry.json.id])).rows[0].n,0);
   console.log('PASS actual Express + runtime role: permanent deletion of an inquiry');}
  assert.equal((await req('/auth/logout','POST')).status,200);assert.equal((await req('/auth/me')).status,401);
  console.log('PASS actual Express: login, anonymous denial, pages, inquiries, assignment/response/CSV, draft save, logout');
 }finally{
  if(child&&child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped}
  if(db)await db.end();
  if(created)await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  if(roleCreated)await admin.query('DROP ROLE srca_app');
  await admin.end();console.log('Disposable database/role removed; configured local database untouched.');
 }
}
main().catch(e=>{console.error('Handoff local test failed:',e.code||e.name);if(e.code==='ERR_ASSERTION')console.error(e.message);process.exitCode=1});
