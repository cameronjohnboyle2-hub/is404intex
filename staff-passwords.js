// Passwords are hashed on the server. Neither plaintext nor hashes reach React.
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const deriveKey = promisify(scrypt);

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await deriveKey(password, salt, 64);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

async function verifyPassword(password, record) {
  const salt = Buffer.from(record?.salt || '', 'hex');
  const expected = Buffer.from(record?.hash || '', 'hex');
  if (salt.length !== 16 || expected.length !== 64) return false;
  const actual = await deriveKey(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}

async function findPassword(pool, email) {
  const result = await pool.query(`
    SELECT credentials.password_salt AS salt, credentials.password_hash AS hash
    FROM srca_demo.staff_login_credentials credentials
    JOIN srca_demo.staff staff USING (staff_id)
    WHERE lower(trim(staff.staff_email)) = $1 AND staff.staff_access_active = true
  `, [email]);
  return result.rows[0] || null;
}

module.exports = { hashPassword, verifyPassword, findPassword };
