// Consent for field reports: legacy retries, recorded consent, withdrawal, no double counting, audit attribution.
// Runs inside one database transaction that is rolled back, so no data is left behind.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { Client } = require('pg');
const { randomUUID } = require('node:crypto');
require('dotenv').config({ quiet: true });

test('report consent is recorded, counted once, withdrawn and audited', async () => {
  const url = new URL(process.env.LOCAL_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  const db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query('BEGIN');
  let failAudit = false; // lets one step prove that a failed audit write undoes the whole change
  const pool = {
    query: (...args) => db.query(...args),
    connect: async () => ({
      query: (sql, args) => failAudit && /INSERT INTO srca_demo\.audit_log/.test(sql)
        ? Promise.reject(Object.assign(new Error('audit down'), { code: '57P01' })) : db.query(({ BEGIN: 'SAVEPOINT route', COMMIT: 'RELEASE SAVEPOINT route', ROLLBACK: 'ROLLBACK TO SAVEPOINT route' })[sql] || sql, args),
      release() {},
    }),
  };
  let server;
  try {
    const staffRows = (await db.query("SELECT staff_id,staff_role FROM srca_demo.staff WHERE staff_access_active=true")).rows;
    const admin = staffRows.find(s => s.staff_role.trim().toLowerCase() === 'admin');
    const editor = staffRows.find(s => ['editor', 'staff'].includes(s.staff_role.trim().toLowerCase()));
    assert.ok(admin && editor, 'local fixtures need an Admin and an Editor');
    // A second Editor created inside this rolled-back transaction, so it is never left behind.
    const other = (await db.query("INSERT INTO srca_demo.staff (staff_first_name, staff_role, staff_access_active) VALUES ('QA-Other','Editor',true) RETURNING staff_id, staff_role")).rows[0];
    const actors = { admin, editor, other };
    const gate = (req, res, next) => {
      const actor = actors[req.headers['x-actor']];
      if (!actor) return res.status(401).json({ error: 'Unauthorized' });
      req.localStaff = actor; next();
    };
    const sameOrigin = (req, origin) => origin === `http://${req.headers.host}`;
    const app = express();
    app.use('/api', require('../local-field')(express, pool, gate, sameOrigin));
    app.use('/api', require('../local-consent')(express, pool, gate, sameOrigin));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, method = 'GET', body, actor = 'admin') => {
      const response = await fetch(base + '/api' + path, { method, headers: { Origin: base, 'Content-Type': 'application/json', 'x-actor': actor }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    };
    const publicCount = async () => (await db.query('SELECT count(*)::int n FROM srca_demo.public_field_activity')).rows[0].n;
    const entry = (extra = {}) => ({ clientId: randomUUID(), type: 'wash_station', title: 'QA consent', community: 'Fictional place', site: 'Fictional station',
      visitDate: '2026-12-03', participantReference: 'QA-PERSON-1', notes: 'n', amount: null, involvesChild: false,
      consent: { participant: true, guardian: false, publicShare: true, method: 'verbal', subjectRef: 'QA-PERSON-1' }, peopleInMedia: [], privateEvidence: [], ...extra });
    const review = (id, actor = 'admin') => call(`/staff/field-entries/${id}`, 'PATCH', { status: 'approved' }, actor);
    const states = async id => (await db.query('SELECT record_state, share_state FROM srca_demo.field_entry_consent_status WHERE field_entry_id=$1', [id])).rows[0];
    const auditFor = async id => (await db.query("SELECT action, actor_staff_id FROM srca_demo.audit_log WHERE entity_type='field_entry' AND entity_id=$1 ORDER BY occurred_at", [id])).rows;

    // 1. A report queued before this change (old checkboxes only): saved once, retried safely, never public.
    const baseline = await publicCount();
    const legacy = entry({ consent: { participant: true, guardian: false, publicShare: true } });
    const legacyCreated = await call('/staff/field-entries', 'POST', legacy, 'editor');
    assert.equal(legacyCreated.status, 201);
    const legacyId = legacyCreated.body.item.id;
    assert.equal((await call('/staff/field-entries', 'POST', legacy, 'editor')).status, 200, 'old queued retry must not duplicate');
    assert.equal((await db.query('SELECT count(*)::int n FROM srca_demo.field_entry_detail WHERE client_id=$1', [legacy.clientId])).rows[0].n, 1);
    assert.deepEqual(await states(legacyId), { record_state: 'legacy', share_state: 'legacy' });
    assert.equal((await db.query("SELECT subject_ref, guardian_ref, method FROM srca_demo.consent WHERE field_entry_id=$1 AND purpose='record_activity'", [legacyId])).rows[0].subject_ref, null, 'no invented subject');
    assert.equal((await review(legacyId)).status, 204, 'legacy attestation keeps a report approvable');
    assert.equal(await publicCount(), baseline, 'legacy attestation never counts publicly');

    // 2. A child needs a guardian reference.
    const noGuardian = await call('/staff/field-entries', 'POST', entry({ involvesChild: true, consent: { participant: true, guardian: true, publicShare: true, method: 'verbal', subjectRef: 'QA-PERSON-1' } }), 'editor');
    assert.equal(noGuardian.status, 400);
    assert.ok(noGuardian.body.fields?.guardianRef || JSON.stringify(noGuardian.body).includes('guardian'));

    // 3. A recorded report counts once after approval, even with many consent and evidence rows.
    const recorded = await call('/staff/field-entries', 'POST', entry(), 'editor');
    assert.equal(recorded.status, 201);
    const id = recorded.body.item.id;
    assert.deepEqual(await states(id), { record_state: 'recorded', share_state: 'recorded' });
    const row = (await db.query("SELECT recorded_by_staff_id, subject_ref FROM srca_demo.consent WHERE field_entry_id=$1 AND purpose='share_anonymous_result'", [id])).rows[0];
    assert.equal(row.recorded_by_staff_id, editor.staff_id, 'recorder comes from the session');
    assert.equal(row.subject_ref, 'QA-PERSON-1');
    assert.equal(await publicCount(), baseline, 'not public before approval');
    assert.equal((await review(id)).status, 204);
    assert.equal(await publicCount(), baseline + 1);
    for (let n = 1; n <= 3; n++) {
      await db.query("INSERT INTO srca_demo.evidence (field_entry_id, evidence_number, evidence_type) VALUES ($1,$2,'site_photo')", [id, n]);
    }
    const extra = await call(`/staff/field-entries/${id}/consents`, 'POST', { clientConsentId: 'qa-consent-aaaa1111', purpose: 'record_activity', decision: 'granted', method: 'written', subjectRef: 'QA-PERSON-2', guardianRequired: false }, 'editor');
    assert.equal(extra.status, 201);
    assert.equal(await publicCount(), baseline + 1, 'several consent/evidence rows must not multiply the report');
    const summary = (await call('/staff/field-summary', 'GET', undefined, 'admin')).body;
    assert.equal(summary.publicActivity, baseline + 1);
    const retriedConsent = await call(`/staff/field-entries/${id}/consents`, 'POST', { clientConsentId: 'qa-consent-aaaa1111', purpose: 'record_activity', decision: 'granted', method: 'written', subjectRef: 'QA-PERSON-2', guardianRequired: false }, 'editor');
    assert.equal(retriedConsent.status, 200, 'consent retry is idempotent');

    // 4. Withdrawal removes the report from public totals; only the owner or an Admin can do it; logged once.
    const shareRow = (await db.query("SELECT consent_id FROM srca_demo.consent WHERE field_entry_id=$1 AND purpose='share_anonymous_result' AND superseded_at IS NULL", [id])).rows[0].consent_id;
    assert.equal((await call(`/staff/consents/${shareRow}/withdraw`, 'POST', {}, 'other')).status, 404);
    assert.equal(await publicCount(), baseline + 1);
    assert.equal((await call(`/staff/consents/${shareRow}/withdraw`, 'POST', {}, 'editor')).status, 200);
    assert.equal(await publicCount(), baseline, 'withdrawal updates public totals at once');
    assert.equal((await states(id)).share_state, 'withdrawn');
    assert.equal((await call(`/staff/consents/${shareRow}/withdraw`, 'POST', {}, 'editor')).status, 200);
    const log = await auditFor(id);
    assert.equal(log.filter(e => e.action === 'consent_withdrawn').length, 1, 'repeat withdrawal adds no second event');
    assert.equal(log.find(e => e.action === 'consent_withdrawn').actor_staff_id, editor.staff_id);
    assert.ok(!JSON.stringify((await db.query("SELECT details FROM srca_demo.audit_log WHERE entity_id=$1", [id])).rows).includes('QA-PERSON'), 'audit holds no private reference');

    // 5. A new decision replaces the withdrawn one and is attributed to the person who recorded it.
    const regrant = await call(`/staff/field-entries/${id}/consents`, 'POST', { clientConsentId: 'qa-consent-bbbb2222', purpose: 'share_anonymous_result', decision: 'granted', method: 'written', subjectRef: 'QA-PERSON-1', guardianRequired: false }, 'admin');
    assert.equal(regrant.status, 201);
    assert.equal(await publicCount(), baseline + 1);
    assert.equal((await auditFor(id)).filter(e => e.action === 'consent_recorded').at(-1).actor_staff_id, admin.staff_id);

    // 6. Approval needs a current permission to record the activity.
    const second = (await call('/staff/field-entries', 'POST', entry(), 'editor')).body.item.id;
    const recordRow = (await db.query("SELECT consent_id FROM srca_demo.consent WHERE field_entry_id=$1 AND purpose='record_activity'", [second])).rows[0].consent_id;
    await call(`/staff/consents/${recordRow}/withdraw`, 'POST', {}, 'admin');
    assert.equal((await review(second)).status, 409);

    // 8. Audit and change succeed or fail together: no success event without the change, no change without the event.
    const third = (await call('/staff/field-entries', 'POST', entry(), 'editor')).body.item.id;
    const thirdShare = (await db.query("SELECT consent_id FROM srca_demo.consent WHERE field_entry_id=$1 AND purpose='share_anonymous_result'", [third])).rows[0].consent_id;
    failAudit = true;
    const failed = await call(`/staff/consents/${thirdShare}/withdraw`, 'POST', {}, 'editor');
    failAudit = false;
    assert.ok(failed.status >= 500, 'withdrawal fails when its audit event cannot be saved');
    assert.equal((await db.query('SELECT withdrawn_at FROM srca_demo.consent WHERE consent_id=$1', [thirdShare])).rows[0].withdrawn_at, null, 'the change was rolled back');
    assert.equal((await auditFor(third)).filter(e => e.action === 'consent_withdrawn').length, 0, 'no success event was left');

    // 7. Totals are role-scoped and counted for the whole set.
    const adminTotals = (await call('/staff/field-summary', 'GET', undefined, 'admin')).body;
    const otherTotals = (await call('/staff/field-summary', 'GET', undefined, 'other')).body;
    assert.ok(adminTotals.pending >= 1);
    assert.ok(adminTotals.pending >= otherTotals.pending);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await db.query('ROLLBACK');
    await db.end();
  }
});
