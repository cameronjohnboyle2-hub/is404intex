// The deployment handoff uses Node.js and PostgreSQL to create an initial Admin from environment values without embedding account secrets.
// Run from the repository after npm ci. Secrets enter through environment, never arguments.
require('dotenv').config({quiet:true});
const {createPool}=require('../connection');
const {hashPassword}=require('../../staff-passwords');
// Validate environment-provided account details and create the initial Admin with salted credentials in a transaction.
async function main(){
 const email=(process.env.BOOTSTRAP_ADMIN_EMAIL||'').trim().toLowerCase();
 const password=process.env.BOOTSTRAP_ADMIN_PASSWORD||'';
 const name=(process.env.BOOTSTRAP_ADMIN_NAME||'').trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<16||password.length>200||!name||name.length>200) throw Error('CONFIG_REQUIRED');
 const pool=createPool(); const db=await pool.connect();
 try{
  await db.query('BEGIN');
  if((await db.query('SELECT 1 FROM srca_demo.staff WHERE lower(trim(staff_email))=$1',[email])).rowCount) throw Error('ACCOUNT_ALREADY_EXISTS');
  const record=await hashPassword(password);
  const {rows:[staff]}=await db.query("INSERT INTO srca_demo.staff(staff_first_name,staff_email,staff_role,staff_access_active) VALUES($1,$2,'Admin',true) RETURNING staff_id",[name,email]);
  await db.query('INSERT INTO srca_demo.staff_login_credentials(staff_id,password_salt,password_hash) VALUES($1,$2,$3)',[staff.staff_id,record.salt,record.hash]);
  await db.query('COMMIT'); console.log('Admin created. No credentials printed.');
 }catch(e){await db.query('ROLLBACK');throw e}finally{db.release();await pool.end()}
}
main().catch(e=>{console.error('Admin bootstrap failed:', /^[A-Z_]+$/.test(e.message)?e.message:(e.code||'VALIDATION_FAILED'));process.exitCode=1});
