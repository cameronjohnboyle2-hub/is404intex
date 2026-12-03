// IS 403: Test the adaptive-capture Express API, flag lifecycle, review, and offline retry contracts.
// Covers flag gating, permissions, validation, templates, idempotent submissions,
// review independence, reporting aggregates/drill-down, and voice fixtures.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const net = require('node:net');
const { randomUUID, randomBytes } = require('node:crypto');
require('dotenv').config({ quiet: true });
const { createPool } = require('../database/connection');
const { hashPassword } = require('../staff-passwords');
const { SEED_IDS, normalizeDecimalAnswer, validateAndNormalizeRecordPayload } = require('../capture-validation');
const { extractSuggestions } = require('../capture-voice');

async function getFreePort() {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}

async function startTestServer({ adaptiveCapture = true, voiceMode = 'off', extraEnv = {} }) {
  const port = await getFreePort();
  const origin = `http://127.0.0.1:${port}`;
  let output = '';
  const child = spawn(process.execPath, ['server.js', '--local-http'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATABASE_TARGET: 'local',
      ENABLE_LOCAL_STAFF_AUTH: 'true',
      ENABLE_LOCAL_INQUIRIES: 'true',
      ENABLE_ADAPTIVE_CAPTURE: adaptiveCapture ? 'true' : 'false',
      CAPTURE_VOICE_MODE: voiceMode,
      GOOGLE_CLIENT_ID: '',
      FACEBOOK_APP_ID: '',
      FACEBOOK_APP_SECRET: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', c => { output += c; });
  child.stderr.on('data', c => { output += c; });
  for (let i = 0; i < 100 && !output.includes('server listening'); i++) {
    if (child.exitCode !== null) throw new Error(`Server exited early: ${output}`);
    await new Promise(r => setTimeout(r, 50));
  }
  assert(output.includes('server listening'), `Server did not start: ${output}`);

  async function request(route, { method = 'GET', body, headers = {}, cookie, foreign = false } = {}) {
    const isRaw = Buffer.isBuffer(body);
    const reqHeaders = {
      Origin: foreign ? 'http://foreign.invalid' : origin,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined || isRaw ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    };
    const response = await fetch(origin + route, {
      method,
      headers: reqHeaders,
      body: body === undefined ? undefined : (isRaw ? body : JSON.stringify(body)),
    });
    const text = await response.text();
    let json;
    try { json = JSON.parse(text); } catch {}
    return {
      status: response.status,
      text,
      json,
      headers: response.headers,
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    };
  }

  return {
    origin,
    request,
    close: async () => {
      if (child.exitCode === null) {
        child.kill();
        await new Promise(resolve => child.once('exit', resolve));
      }
    },
  };
}

test('decimal normalization and voice extractor preserve invariants', () => {
  assert.deepEqual(normalizeDecimalAnswer('12.50'), { omitted: false, value: '12.5', numeric: 12.5 });
  assert.deepEqual(normalizeDecimalAnswer('-0.00'), { omitted: false, value: '0', numeric: 0 });
  assert.deepEqual(normalizeDecimalAnswer(0), { omitted: false, value: '0', numeric: 0 });
  assert.ok(normalizeDecimalAnswer('12.5', { integerOnly: true }).error);
  assert.ok(normalizeDecimalAnswer('12.345').error);
  assert.ok(normalizeDecimalAnswer('1000000001').error);

  const washFields = [
    { id: SEED_IDS.washTapsCheckedFieldId, label: 'Taps checked', type: 'number', integerOnly: true, required: false },
    { id: SEED_IDS.washTapsWorkingFieldId, label: 'Taps working', type: 'number', integerOnly: true, required: false },
    {
      id: SEED_IDS.washConditionFieldId,
      label: 'Station condition',
      type: 'choice',
      required: false,
      options: [{ id: SEED_IDS.washConditionNeedsAttentionOptId, label: 'Needs attention' }],
    },
  ];
  const okSuggestions = extractSuggestions('Station East, 3 taps checked, 2 taps working, Needs attention', washFields);
  assert.equal(okSuggestions.length, 3);
  assert.equal(okSuggestions[0].value, '3');
  assert.equal(okSuggestions[1].value, '2');

  const conflict = extractSuggestions('Taps working 2, taps working 4', washFields);
  assert.equal(conflict.find(s => s.fieldId === SEED_IDS.washTapsWorkingFieldId), undefined);

  const blankNoteCheck = validateAndNormalizeRecordPayload({
    clientSubmissionId: 'sub-blank-0001',
    kind: 'form',
    templateVersionId: SEED_IDS.washVersionId,
    visitDate: '2026-02-30',
    answers: {},
    note: null,
  }, { id: SEED_IDS.washVersionId, state: 'published', fields: washFields });
  assert.ok(blankNoteCheck.error);
});

test('flag OFF keeps /auth/me free of capture capabilities and returns 404 for capture endpoints', async () => {
  const pool = createPool({ target: 'local', localOnly: true });
  const prefix = `cap-flag-off-${randomUUID()}`;
  const adminId = `${prefix}-adm`;
  const email = `${prefix}@example.invalid`;
  const password = randomBytes(16).toString('hex');
  const hash = await hashPassword(password);
  let srv;
  try {
    await pool.query(
      "INSERT INTO srca_demo.staff (staff_id, staff_first_name, staff_email, staff_role, staff_access_active) VALUES ($1, 'FlagOff', $2, 'Admin', true)",
      [adminId, email],
    );
    srv = await startTestServer({
      adaptiveCapture: false,
      extraEnv: { STAFF_PASSWORD_HASHES: JSON.stringify({ [email]: hash }) },
    });
    const login = await srv.request('/auth/password', { method: 'POST', body: { email, password } });
    assert.equal(login.status, 200);
    const me = await srv.request('/auth/me', { cookie: login.cookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.capabilities['capture.use'], undefined);
    const cat = await srv.request('/api/staff/capture/catalog', { cookie: login.cookie });
    assert.equal(cat.status, 404);
  } finally {
    if (srv) await srv.close();
    const cleanupUrl = process.env.LOCAL_MIGRATION_URL || process.env.LOCAL_DATABASE_URL;
    const { Pool } = require('pg');
    const cleanPool = cleanupUrl ? new Pool({ connectionString: cleanupUrl }) : pool;
    try {
      await cleanPool.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id = $1', [adminId]);
      await cleanPool.query('DELETE FROM srca_demo.staff WHERE staff_id = $1', [adminId]);
    } finally {
      if (cleanPool !== pool) await cleanPool.end();
      await pool.end();
    }
  }
});

test('end-to-end adaptive capture workflows: permissions, versioning, idempotency, independent review, reporting & voice', { timeout: 60000 }, async () => {
  const pool = createPool({ target: 'local', localOnly: true });
  const prefix = `cap-qa-${randomUUID()}`;
  const ids = {
    admin: `${prefix}-admin`,
    admin2: `${prefix}-admin2`,
    editor: `${prefix}-editor`,
    viewer: `${prefix}-viewer`,
  };
  const emails = {
    admin: `${prefix}-admin@example.invalid`,
    admin2: `${prefix}-admin2@example.invalid`,
    editor: `${prefix}-editor@example.invalid`,
    viewer: `${prefix}-viewer@example.invalid`,
  };
  const password = randomBytes(18).toString('hex');
  const hash = await hashPassword(password);
  const hashes = Object.fromEntries(Object.values(emails).map(e => [e, hash]));
  const createdTemplateIds = [];
  const createdMetricIds = [];
  const createdClientIds = [];
  let srv;

  try {
    for (const [k, role] of [['admin', 'Admin'], ['admin2', 'Admin'], ['editor', 'Editor'], ['viewer', 'Viewer']]) {
      await pool.query(
        'INSERT INTO srca_demo.staff (staff_id, staff_first_name, staff_last_name, staff_email, staff_role, staff_access_active) VALUES ($1, $2, $3, $4, $5, true)',
        [ids[k], 'QA', k, emails[k], role],
      );
    }

    srv = await startTestServer({
      adaptiveCapture: true,
      voiceMode: 'fixture',
      extraEnv: { STAFF_PASSWORD_HASHES: JSON.stringify(hashes) },
    });

    const login = async (email) => {
      const r = await srv.request('/auth/password', { method: 'POST', body: { email, password } });
      assert.equal(r.status, 200);
      return r.cookie;
    };
    const cookies = {
      admin: await login(emails.admin),
      admin2: await login(emails.admin2),
      editor: await login(emails.editor),
      viewer: await login(emails.viewer),
    };

    // 1. Capabilities & CSP
    assert.equal((await srv.request('/api/staff/capture/catalog')).status, 401);
    assert.equal((await srv.request('/api/staff/capture/catalog', { cookie: cookies.viewer })).status, 403);
    assert.equal((await srv.request('/api/staff/capture/templates', { cookie: cookies.editor })).status, 403);
    assert.equal((await srv.request('/api/staff/capture/records', { cookie: cookies.editor })).status, 403);
    assert.equal((await srv.request('/api/staff/capture/metrics', { cookie: cookies.editor })).status, 403);
    const fieldDoc = await srv.request('/staff/field/');
    assert.equal(fieldDoc.status, 200);
    assert.match(fieldDoc.headers.get('content-security-policy') || '', /default-src 'self'/);

    // 2. Seeded catalog excludes drafts and shows both starter templates
    const cat = await srv.request('/api/staff/capture/catalog', { cookie: cookies.editor });
    assert.equal(cat.status, 200);
    assert.ok(cat.json.items.some(t => t.slug === 'water-wash'));
    assert.ok(cat.json.items.some(t => t.slug === 'school-fee-support'));

    // 3. Create custom template, rename/reorder draft, conflict check, publish, duplicate, archive
    const fieldNumId = randomUUID();
    const fieldCatId = randomUUID();
    const optActiveId = randomUUID();
    const optRetiredId = randomUUID();
    const createdTpl = await srv.request('/api/staff/capture/templates', {
      method: 'POST',
      cookie: cookies.admin,
      body: { title: `${prefix} Clinic Visit`, fields: [] },
    });
    assert.equal(createdTpl.status, 201);
    const customTplId = createdTpl.json.item.id;
    createdTemplateIds.push(customTplId);

    // Foreign origin rejected on write
    assert.equal((await srv.request(`/api/staff/capture/templates/${customTplId}/draft`, {
      method: 'PUT', cookie: cookies.admin, foreign: true,
      body: { title: 'x', expectedRevision: 1, fields: [] },
    })).status, 403);

    // Duplicate field labels rejected (case-insensitive)
    const dupLabelRes = await srv.request(`/api/staff/capture/templates/${customTplId}/draft`, {
      method: 'PUT', cookie: cookies.admin,
      body: {
        title: `${prefix} Clinic Visit`,
        expectedRevision: 1,
        fields: [
          { id: fieldNumId, label: 'People', helpText: '', type: 'number', integerOnly: true, required: false },
          { id: fieldCatId, label: 'people', helpText: '', type: 'text', required: false },
        ],
      },
    });
    assert.equal(dupLabelRes.status, 400);

    // Valid draft save (v1 rev 2)
    const save1 = await srv.request(`/api/staff/capture/templates/${customTplId}/draft`, {
      method: 'PUT', cookie: cookies.admin,
      body: {
        title: `${prefix} Clinic Visit`,
        expectedRevision: 1,
        fields: [
          { id: fieldNumId, label: 'Kits distributed', helpText: 'Count', type: 'number', integerOnly: true, required: false },
          { id: fieldCatId, label: 'Zone', helpText: '', type: 'choice', required: false, options: [
            { id: optActiveId, label: 'North Zone' },
            { id: optRetiredId, label: 'Old Port' },
          ] },
        ],
      },
    });
    assert.equal(save1.status, 200);
    assert.equal(save1.json.item.revision, 2);

    // Stale expectedRevision returns 409 with currentRevision
    const staleDraft = await srv.request(`/api/staff/capture/templates/${customTplId}/draft`, {
      method: 'PUT', cookie: cookies.admin,
      body: { title: 'Stale', expectedRevision: 1, fields: save1.json.item.fields },
    });
    assert.equal(staleDraft.status, 409);
    assert.equal(staleDraft.json.currentRevision, 2);

    // Publish v1
    const pub1 = await srv.request(`/api/staff/capture/templates/${customTplId}/publish`, {
      method: 'POST', cookie: cookies.admin,
      body: { draftVersionId: save1.json.item.id, expectedRevision: 2 },
    });
    assert.equal(pub1.status, 200);
    const v1Id = pub1.json.item.versionId;
    assert.equal(pub1.json.diff.added.length, 2);

    // Edit v2 draft: rename "North Zone" -> "North Sector", retire "Old Port", rename field label
    const save2 = await srv.request(`/api/staff/capture/templates/${customTplId}/draft`, {
      method: 'PUT', cookie: cookies.admin,
      body: {
        title: `${prefix} Clinic Visit v2`,
        expectedRevision: pub1.json.item.versionNo,
        basePublishedVersionId: v1Id,
        fields: [
          { id: fieldNumId, label: 'Hygiene kits', helpText: 'Count', type: 'number', integerOnly: true, required: false },
          { id: fieldCatId, label: 'Zone', helpText: '', type: 'choice', required: false, options: [
            { id: optActiveId, label: 'North Sector' },
          ] },
        ],
      },
    });
    assert.equal(save2.status, 200);
    const pub2 = await srv.request(`/api/staff/capture/templates/${customTplId}/publish`, {
      method: 'POST', cookie: cookies.admin,
      body: { draftVersionId: save2.json.item.id, expectedRevision: 1 },
    });
    assert.equal(pub2.status, 200);
    const v2Id = pub2.json.item.versionId;
    assert.deepEqual(pub2.json.diff.renamed, [{ id: fieldNumId, from: 'Kits distributed', to: 'Hygiene kits' }]);

    // Historical v1 read via ?versionId
    const histRead = await srv.request(`/api/staff/capture/templates/${customTplId}?versionId=${v1Id}`, { cookie: cookies.admin });
    assert.equal(histRead.status, 200);
    assert.equal(histRead.json.item.selectedVersion.versionNo, 1);

    // Duplicate generates fresh UUIDs
    const dupTpl = await srv.request('/api/staff/capture/templates', {
      method: 'POST', cookie: cookies.admin,
      body: { title: `${prefix} Copy`, duplicateFromTemplateId: customTplId },
    });
    assert.equal(dupTpl.status, 201);
    createdTemplateIds.push(dupTpl.json.item.id);
    assert.notEqual(dupTpl.json.item.draftVersion.fields[0].id, fieldNumId);

    // 4. Submissions: WASH cross-field check, delayed v1 historical submission, idempotent retry, conflict, note
    const washInvalid = await srv.request('/api/staff/capture/records', {
      method: 'POST', cookie: cookies.editor,
      body: {
        clientSubmissionId: `${prefix}-wash-bad`,
        kind: 'form',
        templateVersionId: SEED_IDS.washVersionId,
        visitDate: '2026-12-01',
        answers: {
          [SEED_IDS.washTapsCheckedFieldId]: '2',
          [SEED_IDS.washTapsWorkingFieldId]: '3',
        },
        note: null,
      },
    });
    assert.equal(washInvalid.status, 400);
    assert.ok(washInvalid.json.fields[`answers.${SEED_IDS.washTapsWorkingFieldId}`]);

    const subSpecs = [
      { key: 'rec1', versionId: v1Id, date: '2026-11-30', answers: { [fieldNumId]: '0', [fieldCatId]: optRetiredId }, note: 'Zero kits recorded on retired port' },
      { key: 'rec2', versionId: v2Id, date: '2026-12-01', answers: { [fieldNumId]: '4.00'.slice(0, 1) === '4' ? '4' : '4', [fieldCatId]: optActiveId }, note: 'First Dec delivery' },
      { key: 'rec3', versionId: v2Id, date: '2026-12-03', answers: { [fieldNumId]: '6' }, note: 'Unrecorded zone with 6 kits' },
      { key: 'recPend', versionId: v2Id, date: '2026-12-03', answers: { [fieldNumId]: '99' }, note: 'Pending must not affect metrics' },
      { key: 'recRej', versionId: v2Id, date: '2026-12-03', answers: { [fieldNumId]: '88' }, note: 'Rejected must not affect metrics' },
    ];
    const submittedIds = {};
    for (const s of subSpecs) {
      const cid = `${prefix}-${s.key}`;
      createdClientIds.push(cid);
      const r = await srv.request('/api/staff/capture/records', {
        method: 'POST', cookie: cookies.editor,
        body: { clientSubmissionId: cid, kind: 'form', templateVersionId: s.versionId, visitDate: s.date, answers: s.answers, note: s.note },
      });
      assert.equal(r.status, 201, `${s.key}: ${r.text}`);
      submittedIds[s.key] = { id: r.json.item.id, clientId: cid };
    }

    // Duplicate identical POST -> 200 same ID
    const replayOk = await srv.request('/api/staff/capture/records', {
      method: 'POST', cookie: cookies.editor,
      body: {
        clientSubmissionId: submittedIds.rec2.clientId,
        kind: 'form', templateVersionId: v2Id, visitDate: '2026-12-01',
        answers: { [fieldNumId]: '4', [fieldCatId]: optActiveId }, note: 'First Dec delivery',
      },
    });
    assert.equal(replayOk.status, 200);
    assert.equal(replayOk.json.item.id, submittedIds.rec2.id);

    // Duplicate changed payload -> 409 SUBMISSION_CONFLICT
    const replayConflict = await srv.request('/api/staff/capture/records', {
      method: 'POST', cookie: cookies.editor,
      body: {
        clientSubmissionId: submittedIds.rec2.clientId,
        kind: 'form', templateVersionId: v2Id, visitDate: '2026-12-01',
        answers: { [fieldNumId]: '999' }, note: 'Tampered',
      },
    });
    assert.equal(replayConflict.status, 409);
    assert.equal(replayConflict.json.code, 'SUBMISSION_CONFLICT');

    // Standalone note
    const noteCid = `${prefix}-note1`;
    createdClientIds.push(noteCid);
    const noteRes = await srv.request('/api/staff/capture/records', {
      method: 'POST', cookie: cookies.editor,
      body: { clientSubmissionId: noteCid, kind: 'note', templateVersionId: null, visitDate: '2026-12-02', answers: {}, note: 'Follow up with school principal.' },
    });
    assert.equal(noteRes.status, 201);
    const noteId = noteRes.json.item.id;

    // 5. Queue list omits answers/note; Admin2 vs Admin self-review check
    const listRes = await srv.request(`/api/staff/capture/records?templateId=${customTplId}&limit=2`, { cookie: cookies.admin });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.items.length, 2);
    assert.ok(listRes.json.nextCursor);
    for (const row of listRes.json.items) {
      assert.equal(row.answers, undefined);
      assert.equal(row.note, undefined);
    }

    // Admin submits own record and tries self-review -> 403
    const ownCid = `${prefix}-own`;
    createdClientIds.push(ownCid);
    const ownRec = await srv.request('/api/staff/capture/records', {
      method: 'POST', cookie: cookies.admin,
      body: { clientSubmissionId: ownCid, kind: 'note', templateVersionId: null, visitDate: '2026-12-02', answers: {}, note: 'Admin own note.' },
    });
    assert.equal(ownRec.status, 201);
    const selfRev = await srv.request(`/api/staff/capture/records/${ownRec.json.item.id}/review`, {
      method: 'POST', cookie: cookies.admin,
      body: { decision: 'acknowledge' },
    });
    assert.equal(selfRev.status, 403);

    // Reject requires reason; approve rec1..rec3, reject recRej, acknowledge note1
    assert.equal((await srv.request(`/api/staff/capture/records/${submittedIds.recRej.id}/review`, {
      method: 'POST', cookie: cookies.admin, body: { decision: 'reject', reason: '' },
    })).status, 400);
    assert.equal((await srv.request(`/api/staff/capture/records/${submittedIds.recRej.id}/review`, {
      method: 'POST', cookie: cookies.admin, body: { decision: 'reject', reason: 'Duplicate entry' },
    })).status, 200);
    for (const k of ['rec1', 'rec2', 'rec3']) {
      assert.equal((await srv.request(`/api/staff/capture/records/${submittedIds[k].id}/review`, {
        method: 'POST', cookie: cookies.admin, body: { decision: 'approve' },
      })).status, 200);
    }
    assert.equal((await srv.request(`/api/staff/capture/records/${noteId}/review`, {
      method: 'POST', cookie: cookies.admin2, body: { decision: 'acknowledge' },
    })).status, 200);

    // Audit trail check: no note/answer text leaks in audit details
    const auditLeak = await pool.query(
      "SELECT count(*)::int AS n FROM srca_demo.audit_log WHERE details ILIKE '%principal%' OR details ILIKE '%Zero kits%'",
    );
    assert.equal(auditLeak.rows[0].n, 0);

    // 6. Metrics & drill-down across two versions, two months, zero/unrecorded/retired choices
    const previewRes = await srv.request('/api/staff/capture/metrics/preview', {
      method: 'POST', cookie: cookies.admin,
      body: {
        name: 'Preview kits by choice',
        templateId: customTplId,
        operation: 'sum',
        numericFieldId: fieldNumId,
        groupBy: 'choice',
        groupFieldId: fieldCatId,
        from: '2026-11-01',
        to: '2026-12-31',
      },
    });
    assert.equal(previewRes.status, 200);
    const previewBuckets = previewRes.json.item.buckets;
    assert.equal(previewBuckets.find(b => b.key === optActiveId)?.value, '4');
    assert.equal(previewBuckets.find(b => b.key === optActiveId)?.label, 'North Sector');
    assert.equal(previewBuckets.find(b => b.key === optRetiredId)?.value, '0');
    assert.equal(previewBuckets.find(b => b.key === optRetiredId)?.label, 'Old Port');
    assert.equal(previewBuckets.find(b => b.key === 'unrecorded')?.value, '6');
    assert.equal(previewBuckets.find(b => b.key === 'unrecorded')?.label, 'Unrecorded');

    const metricCreate = await srv.request('/api/staff/capture/metrics', {
      method: 'POST', cookie: cookies.admin,
      body: {
        name: `${prefix} Total Kits`,
        templateId: customTplId,
        operation: 'sum',
        numericFieldId: fieldNumId,
        groupBy: 'choice',
        groupFieldId: fieldCatId,
      },
    });
    assert.equal(metricCreate.status, 201);
    const metricId = metricCreate.json.item.id;
    createdMetricIds.push(metricId);

    const drill = await srv.request(`/api/staff/capture/metrics/${metricId}/records?from=2026-11-01&to=2026-12-31&bucketKey=unrecorded`, { cookie: cookies.admin });
    assert.equal(drill.status, 200);
    assert.equal(drill.json.items.length, 1);
    assert.equal(drill.json.items[0].id, submittedIds.rec3.id);
    assert.equal(drill.json.items[0].answers, undefined);

    // Sum metric with no contributing values returns value: null
    const emptySumPreview = await srv.request('/api/staff/capture/metrics/preview', {
      method: 'POST', cookie: cookies.admin,
      body: { name: 'Empty', templateId: customTplId, operation: 'sum', numericFieldId: fieldNumId, groupBy: 'none', from: '2025-01-01', to: '2025-01-31' },
    });
    assert.equal(emptySumPreview.status, 200);
    assert.equal(emptySumPreview.json.item.buckets[0].value, null);
    assert.equal(emptySumPreview.json.item.buckets[0].contributingCount, 0);

    // Archive stops template from appearing in /catalog, while v2 historical submissions STILL work!
    const archRes = await srv.request(`/api/staff/capture/templates/${customTplId}/archive`, { method: 'POST', cookie: cookies.admin, body: {} });
    assert.equal(archRes.status, 200);
    const catAfterArch = await srv.request('/api/staff/capture/catalog', { cookie: cookies.editor });
    assert.equal(catAfterArch.json.items.some(t => t.templateId === customTplId), false);
    const delayedCid = `${prefix}-delayed`;
    createdClientIds.push(delayedCid);
    const delayedPost = await srv.request('/api/staff/capture/records', {
      method: 'POST', cookie: cookies.editor,
      body: { clientSubmissionId: delayedCid, kind: 'form', templateVersionId: v1Id, visitDate: '2026-11-29', answers: { [fieldNumId]: '1' }, note: null },
    });
    assert.equal(delayedPost.status, 201);

    // 7. Voice fixture endpoints: status, clip <= 100 KiB, oversize > 100 KiB, ambiguous leaves blank, no record created
    const vStatus = await srv.request('/api/staff/capture/voice/status', { cookie: cookies.editor });
    assert.equal(vStatus.status, 200);
    assert.equal(vStatus.json.mode, 'fixture');
    assert.equal(vStatus.json.enabled, true);

    const beforeRecords = await pool.query('SELECT count(*)::int AS n FROM srca_demo.capture_record');
    const vOk = await srv.request(`/api/staff/capture/voice/${SEED_IDS.washVersionId}`, {
      method: 'POST',
      cookie: cookies.editor,
      headers: { 'Content-Type': 'audio/webm' },
      body: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]),
    });
    assert.equal(vOk.status, 200);
    assert.equal(vOk.json.simulated, true);
    assert.ok(vOk.json.suggestions.some(s => s.fieldId === SEED_IDS.washTapsCheckedFieldId && s.value === '3'));

    const vOver = await srv.request(`/api/staff/capture/voice/${SEED_IDS.washVersionId}`, {
      method: 'POST',
      cookie: cookies.editor,
      headers: { 'Content-Type': 'audio/webm' },
      body: Buffer.alloc(102401, 1),
    });
    assert.equal(vOver.status, 413);

    const vAmb = await srv.request(`/api/staff/capture/voice/${SEED_IDS.washVersionId}`, {
      method: 'POST',
      cookie: cookies.editor,
      headers: { 'Content-Type': 'audio/webm', 'X-Capture-Voice-Fixture': 'ambiguous' },
      body: Buffer.from('mock-webm'),
    });
    assert.equal(vAmb.status, 200);
    assert.equal(vAmb.json.suggestions.length, 0);

    const afterRecords = await pool.query('SELECT count(*)::int AS n FROM srca_demo.capture_record');
    assert.equal(afterRecords.rows[0].n, beforeRecords.rows[0].n);
  } finally {
    if (srv) await srv.close();
    const cleanupUrl = process.env.LOCAL_MIGRATION_URL || process.env.LOCAL_DATABASE_URL;
    const { Pool } = require('pg');
    const cleanPool = cleanupUrl ? new Pool({ connectionString: cleanupUrl }) : pool;
    try {
      if (createdMetricIds.length) {
        await cleanPool.query('DELETE FROM srca_demo.capture_metric WHERE id = ANY($1::uuid[])', [createdMetricIds]);
      }
      const staffIds = Object.values(ids);
      await cleanPool.query('DELETE FROM srca_demo.capture_record WHERE submitted_by = ANY($1::text[])', [staffIds]);
      if (createdTemplateIds.length) {
        await cleanPool.query('DELETE FROM srca_demo.capture_template_version WHERE template_id = ANY($1::uuid[])', [createdTemplateIds]);
        await cleanPool.query('DELETE FROM srca_demo.capture_template WHERE id = ANY($1::uuid[])', [createdTemplateIds]);
      }
      await cleanPool.query('DELETE FROM srca_demo.audit_log WHERE actor_staff_id = ANY($1::text[])', [staffIds]);
      await cleanPool.query('DELETE FROM srca_demo.staff WHERE staff_id = ANY($1::text[])', [staffIds]);
    } finally {
      if (cleanPool !== pool) await cleanPool.end();
      await pool.end();
    }
  }
});
