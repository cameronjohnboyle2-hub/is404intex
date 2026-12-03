// IS 403: Verify capture schema-readiness behavior with deterministic PostgreSQL pool stubs and no database.
const test = require('node:test');
const assert = require('node:assert/strict');
const createCaptureReadiness = require('../capture-readiness');

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    set() { return this; },
    json(body) { this.body = body; return this; },
  };
}

test('capture readiness skips all queries when disabled', () => {
  let queries = 0;
  const middleware = createCaptureReadiness({ query: async () => { queries += 1; } }, false);
  assert.equal(middleware, null);
  assert.equal(queries, 0);
});

test('capture readiness passes when all four RLS tables and grants are ready', async () => {
  let nextCalls = 0;
  const middleware = createCaptureReadiness({ query: async () => ({ rows: [{ ready: 4 }] }) });
  await middleware({}, responseRecorder(), () => { nextCalls += 1; });
  assert.equal(nextCalls, 1);
});

test('development owners must be explicitly enabled and AWS keeps direct runtime-role checking', async () => {
  const args = [];
  const pool = { query: async (sql, params) => {
    assert.match(sql, /current_user = runtime\.rolname OR \(\$2::boolean AND c\.relowner/);
    assert.match(sql, /p\.polroles = ARRAY\[runtime\.oid\]/);
    args.push(params[1]);
    return { rows: [{ ready: 4 }] };
  } };
  await createCaptureReadiness(pool)({}, responseRecorder(), () => {});
  await createCaptureReadiness(pool, true, { allowDevelopmentOwner: true })({}, responseRecorder(), () => {});
  assert.deepEqual(args, [false, true]);
});

test('capture readiness returns sanitized 503 for partial schemas and catalog errors', async (t) => {
  for (const query of [
    async () => ({ rows: [{ ready: 3 }] }),
    async () => { throw Object.assign(new Error('private connection detail'), { code: '42501' }); },
  ]) {
    await t.test('unavailable source', async () => {
      const res = responseRecorder();
      await createCaptureReadiness({ query })({}, res, () => assert.fail('next must not run'));
      assert.equal(res.statusCode, 503);
      assert.deepEqual(res.body, {
        error: 'The capture database is unavailable or needs setup.',
        code: 'CAPTURE_UNAVAILABLE',
      });
      assert.doesNotMatch(JSON.stringify(res.body), /private connection detail/);
    });
  }
});
