// Private field evidence (receipts and site photos). Only the uploader and Admins can see it;
// it is never part of the public feed. Uploads are idempotent so a retry from a phone
// that lost its connection creates exactly one attachment.
const { STATE_TEXT } = require('./field-consent');
const { writeAudit } = require('./audit');
const { randomUUID } = require('node:crypto');
const { sendError, databaseError, recordId } = require('./api-errors');
const { normalizeRole } = require('./local-permissions');
const { normalizeImage, acceptImageUpload, sendImage } = require('./photo-store');

const EVIDENCE_TYPES = ['receipt', 'site_photo'];
const MAX_ATTACHMENTS_PER_ENTRY = 5;

module.exports = (express, pool, requireStaff, sameOrigin, permissions = {}) => {
  const router = express.Router();
  const canSubmit = permissions.submit || requireStaff;

  const isAdmin = (staff) => normalizeRole(staff.staff_role) === 'Admin';
  // Admins see everything; an Editor sees only evidence on entries they submitted.
  async function loadVisibleEntry(db, staff, entryId) {
    const { rows } = await db.query(
      'SELECT field_entry_id, entered_by_staff_id FROM srca_demo.field_entry WHERE field_entry_id = $1', [entryId]);
    const entry = rows[0];
    if (!entry) return null;
    return isAdmin(staff) || entry.entered_by_staff_id === staff.staff_id ? entry : null;
  }
  function checkOrigin(req, res, next) {
    if (!sameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    next();
  }

  // Attach one private photo to a field entry.
  router.post('/staff/field-entries/:id/evidence', canSubmit, checkOrigin, recordId('id', true), acceptImageUpload,
    async (req, res) => {
      const clientAttachmentId = req.body?.clientAttachmentId;
      const evidenceType = req.body?.evidenceType || 'site_photo';
      if (!req.file) return sendError(res, 400, 'Choose a photo to attach.');
      if (typeof clientAttachmentId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(clientAttachmentId)) {
        return sendError(res, 400, 'The photo is missing its retry code. Try again.');
      }
      if (!EVIDENCE_TYPES.includes(evidenceType)) return sendError(res, 400, 'Choose receipt or site photo.');
      let image;
      try { image = await normalizeImage(req.file.buffer); }
      catch (error) { return sendError(res, error.statusCode || 400, error.message); }

      let client;
      try {
        client = await pool.connect();
        await client.query('BEGIN');
        // One upload at a time per entry keeps evidence_number unique and the count accurate.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))', ['evidence:' + req.params.id]);
        const entry = await loadVisibleEntry(client, req.localStaff, req.params.id);
        if (!entry) { await client.query('ROLLBACK'); return sendError(res, 404, 'Field entry not found.'); }

        const existing = await client.query(
          `SELECT e.evidence_id, e.field_entry_id, i.sha256 FROM srca_demo.evidence_image i
           JOIN srca_demo.evidence e USING (evidence_id) WHERE i.client_attachment_id = $1`, [clientAttachmentId]);
        if (existing.rowCount) {
          await client.query('ROLLBACK');
          const row = existing.rows[0];
          if (String(row.field_entry_id) !== req.params.id) return sendError(res, 409, 'This photo belongs to a different entry.');
          // Same photo sent again after a lost reply: report the original success.
          return res.status(200).json({ item: { id: String(row.evidence_id), sha256: row.sha256 } });
        }
        const count = await client.query('SELECT count(*)::int AS n FROM srca_demo.evidence WHERE field_entry_id = $1', [req.params.id]);
        if (count.rows[0].n >= MAX_ATTACHMENTS_PER_ENTRY) {
          await client.query('ROLLBACK');
          return sendError(res, 409, `An entry can have up to ${MAX_ATTACHMENTS_PER_ENTRY} photos.`);
        }
        const saved = await client.query(
          `INSERT INTO srca_demo.evidence (field_entry_id, evidence_number, evidence_type, evidence_file_key)
           VALUES ($1, $2, $3, $4) RETURNING evidence_id`,
          [req.params.id, count.rows[0].n + 1, evidenceType, 'database:' + clientAttachmentId]);
        const evidenceId = saved.rows[0].evidence_id;
        await client.query(
          `INSERT INTO srca_demo.evidence_image
             (evidence_id, client_attachment_id, image_bytes, mime_type, byte_size, sha256, width_px, height_px)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [evidenceId, clientAttachmentId, image.bytes, image.mimeType, image.byteSize, image.sha256, image.widthPx, image.heightPx]);
        await client.query(
          `INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at)
           VALUES ($1, $2, 'evidence_uploaded', 'evidence', $3, now())`,
          [randomUUID(), req.localStaff.staff_id, String(evidenceId)]);
        await client.query('COMMIT');
        res.status(201).json({ item: { id: String(evidenceId), sha256: image.sha256 } });
      } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        console.error('Evidence save:', error.code || 'DATABASE_ERROR');
        databaseError(res, error, 'The photo could not be saved. Please try again.');
      } finally { client?.release(); }
    });

  // List attachment details (never the bytes) for one entry.
  router.get('/staff/field-entries/:id/evidence', requireStaff, recordId('id', true), async (req, res) => {
    try {
      const entry = await loadVisibleEntry(pool, req.localStaff, req.params.id);
      if (!entry) return sendError(res, 404, 'Field entry not found.');
      const { rows } = await pool.query(
        `SELECT e.evidence_id, e.evidence_type, i.byte_size, i.width_px, i.height_px, i.sha256, i.created_at
         FROM srca_demo.evidence e JOIN srca_demo.evidence_image i USING (evidence_id)
         WHERE e.field_entry_id = $1 ORDER BY e.evidence_number`, [req.params.id]);
      // The permissions the submitter recorded for this report, shown beside its photos.
      const consent = (await pool.query(
        `SELECT c.record_state, c.share_state, d.involves_child
         FROM srca_demo.field_entry_consent_status c JOIN srca_demo.field_entry_detail d USING (field_entry_id)
         WHERE c.field_entry_id = $1`, [req.params.id])).rows[0];
      res.set('Cache-Control', 'no-store').json({
        canDownload: isAdmin(req.localStaff),
        // Permission states come from srca_demo.consent, in the same words as the review screen.
        permissions: consent && {
          recordState: consent.record_state, shareState: consent.share_state, involvesChild: consent.involves_child,
          recordText: STATE_TEXT[consent.record_state], shareText: STATE_TEXT[consent.share_state],
        },
        items: rows.map(row => ({
        id: String(row.evidence_id), type: row.evidence_type, bytes: row.byte_size,
        width: row.width_px, height: row.height_px, sha256: row.sha256, savedAt: row.created_at,
        url: `/api/staff/evidence/${row.evidence_id}/image`,
      })) });
    } catch (error) { databaseError(res, error, 'Evidence could not be loaded.'); }
  });

  // The image itself: signed-in staff who may see this entry only.
  router.get('/staff/evidence/:evidenceId/image', requireStaff, recordId('evidenceId', true), async (req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT e.field_entry_id, i.image_bytes, i.mime_type, i.byte_size, i.sha256
         FROM srca_demo.evidence e JOIN srca_demo.evidence_image i USING (evidence_id)
         WHERE e.evidence_id = $1`, [req.params.evidenceId]);
      if (!rows[0] || !(await loadVisibleEntry(pool, req.localStaff, rows[0].field_entry_id))) {
        return sendError(res, 404, 'Photo not found.');
      }
      if (req.query.download === '1') {
        // Only Admins may take a copy out of the portal; each download is recorded.
        if (!isAdmin(req.localStaff)) return sendError(res, 403, 'Only an Admin can download photos.');
        await pool.query(
          `INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at)
           VALUES ($1, $2, 'evidence_downloaded', 'evidence', $3, now())`,
          [randomUUID(), req.localStaff.staff_id, req.params.evidenceId]);
        return sendImage(res, rows[0], { downloadName: `srca-photo-${req.params.evidenceId}.webp` });
      }
      // Opening a private evidence image is a sensitive read, so it is logged (list pages and thumbnails
      // of public content are not). Recorded before the image is served.
      await writeAudit(pool, { actorId: req.localStaff.staff_id, action: 'evidence_viewed', entityType: 'evidence', entityId: req.params.evidenceId });
      sendImage(res, rows[0]);
    } catch (error) { databaseError(res, error, 'The photo could not be loaded.'); }
  });

  return router;
};
