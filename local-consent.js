// Recording and withdrawing consent, and role-scoped field totals.
// Every employee ID comes from the signed-in session. Totals are counted from saved records.
const { randomUUID } = require('node:crypto');
const { sendError, databaseError, recordId } = require('./api-errors');
const { normalizeRole } = require('./local-permissions');
const { METHODS } = require('./field-consent');
const { writeAudit } = require('./audit');

const REPORT_PURPOSES = ['record_activity', 'share_anonymous_result'];

module.exports = (express, pool, requireStaff, sameOrigin, permissions = {}) => {
  const router = express.Router();
  const canSubmit = permissions.submit || requireStaff;
  const canRead = permissions.read || requireStaff;
  const isAdmin = (staff) => normalizeRole(staff.staff_role) === 'Admin';
  const checkOrigin = (req, res, next) =>
    sameOrigin(req, req.headers.origin) ? next() : sendError(res, 403, 'Request origin could not be verified.');

  // Admins act on any report; an Editor only on a report they submitted.
  async function reportFor(db, staff, entryId, lock = false) {
    const { rows } = await db.query(
      `SELECT field_entry_id, entered_by_staff_id FROM srca_demo.field_entry WHERE field_entry_id = $1 ${lock ? 'FOR UPDATE' : ''}`, [entryId]);
    const entry = rows[0];
    return entry && (isAdmin(staff) || entry.entered_by_staff_id === staff.staff_id) ? entry : null;
  }

  const publicRow = (row) => ({
    id: row.consent_id, purpose: row.purpose, decision: row.decision, origin: row.origin,
    subjectRef: row.subject_ref, guardianRequired: row.guardian_required, guardianRef: row.guardian_ref,
    method: row.method, recordedAt: row.recorded_at, recordedBy: row.recorded_by_staff_id,
    withdrawnAt: row.withdrawn_at, supersededAt: row.superseded_at,
  });

  router.get('/staff/field-entries/:id/consents', requireStaff, recordId('id', true), async (req, res) => {
    try {
      if (!await reportFor(pool, req.localStaff, req.params.id)) return sendError(res, 404, 'Field entry not found.');
      const { rows } = await pool.query(
        'SELECT * FROM srca_demo.consent WHERE field_entry_id = $1 ORDER BY recorded_at, consent_id', [req.params.id]);
      res.set('Cache-Control', 'no-store').json({ items: rows.map(publicRow) });
    } catch (error) { databaseError(res, error, 'Permissions could not be loaded.'); }
  });

  // Record a new decision. It replaces the older row for the same purpose (kept as history).
  router.post('/staff/field-entries/:id/consents', canSubmit, checkOrigin, recordId('id', true),
    express.json({ limit: '4kb' }), async (req, res) => {
      const body = req.body || {};
      const problems = {};
      if (typeof body.clientConsentId !== 'string' || body.clientConsentId.length < 8 || body.clientConsentId.length > 100) problems.clientConsentId = 'A consent ID is required.';
      if (!REPORT_PURPOSES.includes(body.purpose)) problems.purpose = 'Choose what the permission is for.';
      if (!['granted', 'declined'].includes(body.decision)) problems.decision = 'Choose granted or declined.';
      if (!METHODS.includes(body.method)) problems.method = 'Choose verbal or written.';
      if (typeof body.subjectRef !== 'string' || !body.subjectRef.trim() || body.subjectRef.length > 200) problems.subjectRef = 'Enter a private reference for the person.';
      if (typeof body.guardianRequired !== 'boolean') problems.guardianRequired = 'Say whether a guardian is needed.';
      if (body.guardianRequired && (typeof body.guardianRef !== 'string' || !body.guardianRef.trim() || body.guardianRef.length > 200)) problems.guardianRef = 'Enter the private guardian reference.';
      if (Object.keys(problems).length) return sendError(res, 400, 'Please correct the permission details.', problems);
      let client;
      try {
        client = await pool.connect();
        await client.query('BEGIN');
        if (!await reportFor(client, req.localStaff, req.params.id, true)) {
          await client.query('ROLLBACK');
          return sendError(res, 404, 'Field entry not found.');
        }
        const previous = await client.query('SELECT consent_id, field_entry_id, purpose FROM srca_demo.consent WHERE client_consent_id = $1', [body.clientConsentId]);
        if (previous.rowCount) {
          await client.query('ROLLBACK');
          const same = String(previous.rows[0].field_entry_id) === req.params.id && previous.rows[0].purpose === body.purpose;
          return same ? res.status(200).json({ item: { id: previous.rows[0].consent_id } }) : sendError(res, 409, 'This consent ID is already used.');
        }
        const replaced = await client.query(
          `UPDATE srca_demo.consent SET superseded_at = now()
           WHERE field_entry_id = $1 AND purpose = $2 AND superseded_at IS NULL`, [req.params.id, body.purpose]);
        const id = randomUUID();
        await client.query(
          `INSERT INTO srca_demo.consent (consent_id, field_entry_id, purpose, origin, subject_ref, guardian_required, guardian_ref,
             recorded_by_staff_id, decision, recorded_at, method, client_consent_id)
           VALUES ($1,$2,$3,'recorded',$4,$5,$6,$7,$8,now(),$9,$10)`,
          [id, req.params.id, body.purpose, body.subjectRef.trim(), body.guardianRequired,
            body.guardianRequired ? body.guardianRef.trim() : null, req.localStaff.staff_id, body.decision, body.method, body.clientConsentId]);
        await writeAudit(client, { actorId: req.localStaff.staff_id, action: 'consent_recorded', entityType: 'field_entry', entityId: req.params.id,
          details: { consentId: id, purpose: body.purpose, decision: body.decision, replaced: replaced.rowCount } });
        await client.query('COMMIT');
        res.status(201).json({ item: { id } });
      } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        databaseError(res, error, 'Permission could not be saved. Please try again.');
      } finally { client?.release(); }
    });

  // Withdraw a permission (report, evidence, photo or story). Public totals, feeds and image links
  // read this row on every request, so they change immediately. This is withdrawal, not deletion.
  router.post('/staff/consents/:consentId/withdraw', canSubmit, checkOrigin, express.json({ limit: '1kb' }), async (req, res) => {
    if (typeof req.params.consentId !== 'string' || req.params.consentId.length > 100) return sendError(res, 404, 'Not found.');
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const found = await client.query('SELECT * FROM srca_demo.consent WHERE consent_id = $1 FOR UPDATE', [req.params.consentId]);
      const row = found.rows[0];
      const allowed = row && (row.field_entry_id
        ? await reportFor(client, req.localStaff, row.field_entry_id)
        : isAdmin(req.localStaff));
      if (!row || !allowed) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Permission not found.');
      }
      if (row.withdrawn_at) { // already withdrawn: nothing changes, so no second event
        await client.query('ROLLBACK');
        return res.status(200).json({ item: { id: row.consent_id, withdrawnAt: row.withdrawn_at } });
      }
      const updated = await client.query(
        'UPDATE srca_demo.consent SET withdrawn_at = now(), withdrawn_by_staff_id = $2 WHERE consent_id = $1 RETURNING withdrawn_at',
        [row.consent_id, req.localStaff.staff_id]);
      const target = row.field_entry_id ? ['field_entry', row.field_entry_id] : row.evidence_id ? ['evidence', row.evidence_id]
        : row.photo_id ? ['photo', row.photo_id] : ['story', row.story_id];
      await writeAudit(client, { actorId: req.localStaff.staff_id, action: 'consent_withdrawn', entityType: target[0], entityId: target[1],
        details: { consentId: row.consent_id, purpose: row.purpose } });
      await client.query('COMMIT');
      res.status(200).json({ item: { id: row.consent_id, withdrawnAt: updated.rows[0].withdrawn_at } });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      databaseError(res, error, 'Permission could not be withdrawn. Please try again.');
    } finally { client?.release(); }
  });

  // Totals for the dashboard, counted from saved records for the whole set (not the visible page).
  //   pending: pending reports this role can see      approved: approved reports this role can see
  //   publicActivity: approved + released + current recorded permission to share anonymous results
  // One report counts once however many photos or consent rows it has. These are visits/reports,
  // not unique students or beneficiaries.
  router.get('/staff/field-summary', canRead, async (req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT count(*) FILTER (WHERE e.field_review_status = 'pending')::int  AS pending,
               count(*) FILTER (WHERE e.field_review_status = 'approved')::int AS approved,
               (SELECT count(*)::int FROM srca_demo.public_field_activity)    AS public_activity
        FROM srca_demo.field_entry e
        JOIN srca_demo.field_entry_detail d USING (field_entry_id)
        WHERE ($1 = 'Admin' OR ($1 = 'Editor' AND e.entered_by_staff_id = $2) OR e.field_review_status = 'approved')`,
        [normalizeRole(req.localStaff.staff_role), req.localStaff.staff_id]);
      res.set('Cache-Control', 'no-store').json({ pending: rows[0].pending, approved: rows[0].approved, publicActivity: rows[0].public_activity });
    } catch (error) { databaseError(res, error, 'Totals unavailable.'); }
  });

  return router;
};
