// The API development login uses Node.js and PostgreSQL to resolve an optional loopback-only test identity from ignored environment configuration.
// The optional test prefill is served only by a local development server.
// Its values come from the ignored environment file, never the committed frontend.
const { findPassword, verifyPassword } = require("./staff-passwords");
const loopback = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1",
  "localhost",
  "[::1]",
]);

// Validate environment, network binding and credentials before returning an optional local test-login identity.
module.exports = async function localTestLogin(
  request,
  pool,
  env = process.env,
) {
  if (
    env.LOCAL_TEST_LOGIN_PREFILL !== "true" ||
    env.NODE_ENV === "production" ||
    env.ENABLE_LOCAL_STAFF_AUTH !== "true" ||
    (env.DATABASE_TARGET || "local") !== "local" ||
    !loopback.has(request.socket.remoteAddress) ||
    !loopback.has(request.socket.localAddress)
  )
    return null;
  let host;
  try {
    host = new URL("http://" + request.headers.host).hostname;
  } catch {
    return null;
  }
  if (!loopback.has(host)) return null;
  const email = env.LOCAL_TEST_LOGIN_EMAIL;
  const password = env.LOCAL_TEST_LOGIN_PASSWORD;
  if (
    email !== "jacob@example.org" ||
    !password ||
    password.length > 1024 ||
    !pool
  )
    return null;
  const account = await pool.query(
    `SELECT staff_id FROM srca_demo.staff
    WHERE lower(trim(staff_email))=$1 AND staff_access_active=true AND lower(trim(staff_role))='admin'`,
    [email],
  );
  if (account.rowCount !== 1) return null;
  let record = await findPassword(pool, email);
  if (!record) {
    try {
      record = JSON.parse(env.STAFF_PASSWORD_HASHES || "{}")[email];
    } catch {
      return null;
    }
  }
  if (!(await verifyPassword(password, record))) return null;
  return { email, password };
};
