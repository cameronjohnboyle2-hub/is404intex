// The guarded field API uses Express and PostgreSQL transactions for validated submissions, retry deduplication and Admin review before public sharing.
const { sendError, databaseError, recordId } = require('./api-errors');
// Fictional local-only online entries. These flags do not establish real consent or offline sync.
const { randomUUID, createHash } = require('node:crypto');
const { normalizeRole } = require('./local-permissions');
const { createFieldStory, storyErrors } = require('./project-stories');

// Return whether the input is nonblank text within the allowed length.
function boundedText(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

// Validate an actual calendar date by round-tripping its ISO date representation.
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && value.slice(0, 4) !== '0000';
}

// Return field errors for supported activity types, bounded values and required participant/guardian consent.
function entryErrors(entry) {
  if (!entry || typeof entry !== 'object') return { entry: 'Enter the field record details.' };
  const fields = {};
  for (const [key, maximum] of Object.entries({ clientId: 100, title: 200, community: 200, site: 200 })) {
    if (!boundedText(entry[key], maximum)) fields[key] = `Enter ${key} (maximum ${maximum} characters).`;
  }
  if (!['school_fee', 'wash_station'].includes(entry.type)) fields.type = 'Choose school-fee support or a wash-station visit.';
  if (!validDate(entry.visitDate)) fields.visitDate = 'Enter a valid visit date.';
  if (typeof entry.notes !== 'string' || entry.notes.length > 5000) fields.notes = 'Keep notes under 5000 characters.';
  if (typeof entry.participantReference !== 'string' || entry.participantReference.length > 200) fields.participantReference = 'Keep the private reference under 200 characters.';
  if (!(entry.amount === null || (typeof entry.amount === 'number' && Number.isFinite(entry.amount) && entry.amount >= 0 && entry.amount <= 999999999999))) fields.amount = 'Enter a non-negative amount within the supported range.';
  if (entry.consent?.participant !== true || typeof entry.involvesChild !== 'boolean' ||
      typeof entry.consent?.guardian !== 'boolean' || typeof entry.consent?.publicShare !== 'boolean' ||
      (entry.involvesChild && !entry.consent.guardian)) fields.consent = 'Record participant consent and guardian consent when a child is involved.';
  if (!Array.isArray(entry.peopleInMedia) || entry.peopleInMedia.length > 1 ||
      !entry.peopleInMedia.every(person => person && person.consent === true && typeof person.isChild === 'boolean' && (!person.isChild || person.guardianConsent === true))) fields.peopleInMedia = 'Complete consent for each person shown in media.';
  if (entry.privateEvidence?.length > 0) fields.privateEvidence = 'Photo and evidence uploads are not connected for this workflow.';
  if (entry.story) {
    Object.assign(fields, storyErrors({title:entry.story.title,body:entry.story.body,consent:{
      participant:entry.consent?.participant,publicShare:entry.consent?.publicShare,
      involvesChild:entry.involvesChild,guardian:entry.consent?.guardian,
      subjectRef:entry.story.subjectRef,guardianRef:entry.story.guardianRef,
    }}));
  }
  return fields;
}

// Convert a joined PostgreSQL field row to the staff API shape without inventing stored evidence.
function staffEntry(row) {
  return {
    id: String(row.field_entry_id), clientId: row.client_id, type: row.entry_type, title: row.title,
    submittedBy: row.entered_by_staff_id,
    project: row.project_name || 'Fictional Community Learning Project', community: row.community, site: row.site,
    visitDate: row.activity_on, participantReference: row.participant_reference || 'Not recorded',
    amount: row.amount, notes: row.notes || '', status: row.field_review_status,
    approvedAt: row.field_reviewed_at,
    approvedPublicly: row.field_review_status === 'approved' && Boolean(row.field_public_release_at) && row.public_share,
    syncStatus: 'synced', involvesChild: row.involves_child,
    consent: { participant: row.participant_consent, guardian: row.guardian_consent, publicShare: row.public_share },
    peopleInMedia: row.people_in_media ? [{ consent: row.participant_consent, isChild: row.involves_child, guardianConsent: row.guardian_consent }] : [],
    privateEvidence: [], hasPrivateEvidence: false,
    reviewHistory: row.field_reviewed_at ? [{
      action: row.field_review_status, by: [row.staff_first_name, row.staff_last_name].filter(Boolean).join(' '),
      at: row.field_reviewed_at, reason: row.field_rejection_reason,
    }] : [],
    createdAt: row.field_received_at,
  };
}

// Build and return an Express router using the injected database/access helpers for this local field workflow.
module.exports = (express, pool, requireStaff, sameOrigin, permissions = {}) => {
  const router = express.Router();
  const canRead = permissions.read || requireStaff;
  const canSubmit = permissions.submit || requireStaff;
  const canReview = permissions.review || requireStaff;
  const canReadResults = permissions.results || requireStaff;

  // Return role-filtered field entries, reducing other staff records to approved summaries without private details.
  router.get('/staff/field-entries', canRead, async (req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT e.*, d.*, p.project_name, s.staff_first_name, s.staff_last_name
        FROM srca_demo.field_entry e
        JOIN srca_demo.local_field_test_detail d USING (field_entry_id)
        JOIN srca_demo.project p ON p.project_id = e.project_id
        LEFT JOIN srca_demo.staff s ON s.staff_id = e.field_reviewed_by_staff_id
        WHERE ($1='Admin' OR ($1='Editor' AND e.entered_by_staff_id=$2) OR e.field_review_status='approved')
        ORDER BY e.field_received_at DESC`, [normalizeRole(req.localStaff.staff_role), req.localStaff.staff_id]);
      const items = rows.map(row => {
        const item = staffEntry(row);
        if (normalizeRole(req.localStaff.staff_role) === 'Admin' ||
            (normalizeRole(req.localStaff.staff_role) === 'Editor' && row.entered_by_staff_id === req.localStaff.staff_id)) return item;
        // Approved staff summaries never include references, notes, evidence or consent details.
        return { id: item.id, type: item.type, title: 'Approved field activity', project: item.project,
          community: item.community, site: item.site, visitDate: item.visitDate, status: item.status,
          approvedAt: item.approvedAt, approvedPublicly: item.approvedPublicly, syncStatus: item.syncStatus,
          summaryOnly: true };
      });
      res.set('Cache-Control', 'no-store').json({ items });
    } catch (error) {
      console.error('Local field read:', error.code || 'DATABASE_ERROR');
      sendError(res, 503, 'Field entries unavailable.');
    }
  });

  // Validate a visit and consent, deduplicate its client ID and atomically save details, audit and any optional story.
  router.post('/staff/field-entries', canSubmit, express.json({ limit: '16kb' }), async (req, res) => {
    if (!sameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    const entry = req.body;
    const fields = entryErrors(entry);
    if (Object.keys(fields).length) return sendError(res, 400, 'Please correct the field entry details.', fields);
    // Hash the original request to preserve the existing client retry contract.
    const hash = createHash('sha256').update(JSON.stringify(entry)).digest('hex');
    let client;
    try {
      client = await pool.connect();
      // Keep related data, consent and audit changes in one transaction so a failed step cannot leave a partially completed action.
      await client.query('BEGIN');
      // Serialize matching client IDs so concurrent retries cannot create two entries.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [entry.clientId]);
      const previous = await client.query(`
        SELECT field_entry_id, request_hash FROM srca_demo.local_field_test_detail WHERE client_id = $1`, [entry.clientId]);
      if (previous.rowCount) {
        await client.query('ROLLBACK');
        if (previous.rows[0].request_hash === hash) return res.status(200).json({ item: { id: String(previous.rows[0].field_entry_id) } });
        return sendError(res, 409, 'This client ID already belongs to a different entry.');
      }
      const projectId = entry.projectId || process.env.FIELD_PROJECT_ID || 'LOCAL-MAP-DEMO-001';
      if (typeof projectId !== 'string' || !(await client.query('SELECT 1 FROM srca_demo.project WHERE project_id=$1',[projectId])).rowCount) {
        await client.query('ROLLBACK');
        return sendError(res,400,'Choose an existing project.',{projectId:'Choose an existing project.'});
      }
      const saved = await client.query(`
        INSERT INTO srca_demo.field_entry
          (offline_entry_uuid, project_id, entered_by_staff_id, entry_type, activity_on,
           captured_at, last_edited_at, server_version, field_received_at, field_review_status)
        VALUES ($1, $2, $3, $4, $5, now(), now(), 1, now(), 'pending')
        RETURNING field_entry_id`, [randomUUID(), projectId,
          req.localStaff.staff_id, entry.type, entry.visitDate]);
      const id = saved.rows[0].field_entry_id;
      // Keep fictional test details separate from existing non-test field records.
      await client.query(`
        INSERT INTO srca_demo.local_field_test_detail
          (field_entry_id, client_id, request_hash, title, community, site, participant_reference,
           notes, amount, participant_consent, involves_child, guardian_consent, public_share, people_in_media)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [id, entry.clientId, hash, entry.title.trim(), entry.community.trim(), entry.site.trim(),
          entry.participantReference.trim(), entry.notes.trim(), entry.amount, entry.consent.participant,
          entry.involvesChild, entry.consent.guardian, entry.consent.publicShare, entry.peopleInMedia.length > 0]);
      await client.query(`
        INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at)
        VALUES ($1, $2, 'field_submitted', 'field_entry', $3, now())`, [randomUUID(), req.localStaff.staff_id, String(id)]);
      const storyId = await createFieldStory(client, req.localStaff, id, projectId, entry);
      await client.query('COMMIT');
      res.status(201).json({ item: { id: String(id), ...(storyId ? {storyId} : {}) } });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local field save:', error.code || 'DATABASE_ERROR');
      if (error.statusCode) sendError(res,error.statusCode,error.message,error.fields);
      else databaseError(res, error, 'Field entry could not be saved. Please try again.');
    } finally { client?.release(); }
  });

  // Lock a pending submission and save an Admin approval/rejection; Admin self-approval is permitted but consent is still required.
  router.patch('/staff/field-entries/:id', canReview, recordId('id', true), express.json({ limit: '8kb' }), async (req, res) => {
    if (!sameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    const decision = req.body;
    const validRejection = decision?.status !== 'rejected' || boundedText(decision.rejectionReason, 2000);
    if (!['approved', 'rejected'].includes(decision?.status) || !/^\d+$/.test(req.params.id) || !validRejection) {
      return sendError(res, 400, 'Invalid review decision.');
    }
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const record = await client.query(`
        SELECT e.field_review_status, e.entered_by_staff_id, d.*
        FROM srca_demo.field_entry e JOIN srca_demo.local_field_test_detail d USING (field_entry_id)
        WHERE e.field_entry_id = $1 FOR UPDATE OF e`, [req.params.id]);
      if (!record.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Entry not found.');
      }
      const entry = record.rows[0];
      // Policy (user decision, Dec 2 2026): Admins may approve their own submissions;
      // submissions from every other role still need an Admin's approval.
      if (normalizeRole(req.localStaff.staff_role) !== 'Admin') {
        await client.query('ROLLBACK');
        return sendError(res, 403, 'Only an Admin can review this submission.');
      }
      // Admin review alone does not permit public sharing: child involvement still requires guardian consent.
      const incompleteConsent = !entry.participant_consent || (entry.involves_child && !entry.guardian_consent);
      if (entry.field_review_status !== 'pending' || (decision.status === 'approved' && incompleteConsent)) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'Entry already reviewed or consent is incomplete.');
      }
      await client.query(`
        UPDATE srca_demo.field_entry
        SET field_review_status = $2, field_reviewed_by_staff_id = $3, field_reviewed_at = now(),
            field_rejection_reason = $4,
            field_public_release_at = CASE WHEN $2 = 'approved' AND $5 THEN now() ELSE NULL END
        WHERE field_entry_id = $1`,
        [req.params.id, decision.status, req.localStaff.staff_id,
          decision.status === 'rejected' ? decision.rejectionReason.trim() : null, entry.public_share]);
      await client.query(`
        INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at)
        VALUES ($1, $2, $3, 'field_entry', $4, now())`,
        [randomUUID(), req.localStaff.staff_id, `field_${decision.status}`, req.params.id]);
      await client.query('COMMIT');
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local field review:', error.code || 'DATABASE_ERROR');
      databaseError(res, error, 'Review could not be saved. Please try again.');
    } finally { client?.release(); }
  });

  // Results omit participant references, private notes, evidence and precise locations.
  // Return approved shareable field summaries with private references, notes and evidence excluded.
  router.get('/staff/public-results', canReadResults, async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT e.field_entry_id, e.entry_type, e.field_reviewed_at, e.field_received_at, p.project_name
        FROM srca_demo.field_entry e JOIN srca_demo.local_field_test_detail d USING (field_entry_id)
        JOIN srca_demo.project p ON p.project_id = e.project_id
        WHERE e.field_review_status = 'approved' AND e.field_public_release_at IS NOT NULL
          AND d.participant_consent AND d.public_share AND (NOT d.involves_child OR d.guardian_consent)
        ORDER BY e.field_reviewed_at DESC, e.field_entry_id`);
      res.set('Cache-Control', 'no-store').json({ items: rows.map(row => ({
        id: String(row.field_entry_id), type: row.entry_type, project: row.project_name,
        community: 'Local fictional result', approvedAt: row.field_reviewed_at, createdAt: row.field_received_at,
      })) });
    } catch (error) {
      console.error('Local staff results:', error.code || 'DATABASE_ERROR');
      sendError(res, 503, 'Results unavailable.');
    }
  });

  // Return counts only for reviewed activities with public-sharing and required guardian consent.
  router.get('/public/local-field-results', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT e.entry_type, count(*)::int AS count
        FROM srca_demo.field_entry e JOIN srca_demo.local_field_test_detail d USING (field_entry_id)
        WHERE e.field_review_status = 'approved' AND e.field_public_release_at IS NOT NULL
          AND d.participant_consent AND d.public_share AND (NOT d.involves_child OR d.guardian_consent)
        GROUP BY e.entry_type`);
      res.set('Cache-Control', 'no-store').json({ results: rows });
    } catch { sendError(res, 503, 'Results unavailable.'); }
  });
  return router;
};
