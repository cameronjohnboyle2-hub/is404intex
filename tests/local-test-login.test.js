// API/database verification uses Node.js to check development-only login guards and staff identity validation. Fixtures are test evidence, not proof of deployed services.
const test = require("node:test");
const assert = require("node:assert/strict");
const localTestLogin = require("../local-test-login");
const { hashPassword } = require("../staff-passwords");

test("test login prefill stays on loopback development and verifies the existing account", async () => {
  const password = "FictionalTestOnly1!";
  const record = await hashPassword(password);
  let queries = 0;
  const pool = {
    query: async (sql) => {
      queries++;
      return sql.includes("staff_login_credentials")
        ? { rows: [record], rowCount: 1 }
        : { rows: [{ staff_id: "fictional-admin" }], rowCount: 1 };
    },
  };
  const env = {
    NODE_ENV: "test",
    DATABASE_TARGET: "local",
    ENABLE_LOCAL_STAFF_AUTH: "true",
    LOCAL_TEST_LOGIN_PREFILL: "true",
    LOCAL_TEST_LOGIN_EMAIL: "jacob@example.org",
    LOCAL_TEST_LOGIN_PASSWORD: password,
  };
  const request = {
    headers: { host: "127.0.0.1:3000" },
    socket: { remoteAddress: "127.0.0.1", localAddress: "127.0.0.1" },
  };
  assert.deepEqual(await localTestLogin(request, pool, env), {
    email: "jacob@example.org",
    password,
  });
  for (const change of [
    { NODE_ENV: "production" },
    { DATABASE_TARGET: "supabase" },
    { ENABLE_LOCAL_STAFF_AUTH: "false" },
    { LOCAL_TEST_LOGIN_PREFILL: "false" },
  ]) {
    queries = 0;
    assert.equal(
      await localTestLogin(request, pool, { ...env, ...change }),
      null,
    );
    assert.equal(queries, 0);
  }
  for (const changed of [
    { ...request, headers: { host: "outside.example" } },
    { ...request, socket: { ...request.socket, remoteAddress: "192.0.2.12" } },
    { ...request, socket: { ...request.socket, localAddress: "192.0.2.4" } },
  ]) {
    queries = 0;
    assert.equal(await localTestLogin(changed, pool, env), null);
    assert.equal(queries, 0);
  }
  assert.equal(
    await localTestLogin(request, pool, {
      ...env,
      LOCAL_TEST_LOGIN_PASSWORD: "WrongPassword1!",
    }),
    null,
  );
});
