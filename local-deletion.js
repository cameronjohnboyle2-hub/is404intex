// Admin permanent deletion of a field report, a story or an inquiry, with two confirmations.
//
//   1. POST   /staff/permanent-deletions/:kind/:id/prepare   {confirmed:true}
//        Admin confirmed "this is the right record". Returns what will be deleted and a one-time token.
//   2. DELETE /staff/permanent-deletions/:kind/:id            {token, confirmation:'DELETE'}
//        Deletes everything in ONE database transaction, or nothing.
//
// The server enforces both steps: Admin only, same-origin, and a token that is stored (hashed) in the
// database, tied to this Admin, this sign-in session and this record, that expires, can be used once, and
// stops working if the record's dependents changed after step 1. Hiding a button is not the protection.
//
// Deletion boundary (see docs/PERMANENT_DELETION_REPORT_2026-12-03.md): rows and image bytes in this
// database. NOT erased: database backups, files already downloaded or cached by someone, legacy files in
// .local-uploads, and audit rows (the audit keeps only who/what/when, never the deleted content).
const { randomBytes, createHash } = require('node:crypto');
const { sendError, databaseError } = require('./api-errors');
const { normalizeRole } = require('./local-permissions');
const { writeAudit } = require('./audit');

const KINDS = {
  field: { label: 'Field report', auditType: 'field_entry' },
  story: { label: 'Story', auditType: 'story' },
  inquiry: { label: 'Inquiry', auditType: 'inquiry' },
};
const TOKEN_LIFETIME_MINUTES = 5;

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const ids = (rows, key) => rows.map((row) => String(row[key])).sort();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------------------------
// Plans: look at one record and everything it owns. Used for the preview AND for the real delete,
// so what Elizabeth confirmed is what is deleted. `lock` makes the root row wait for other changes.
// ---------------------------------------------------------------------------------------------

async function planField(db, id, lock) {
  const root = (await db.query(`
    SELECT e.field_entry_id, e.field_review_status, d.title, d.client_id
    FROM srca_demo.field_entry e LEFT JOIN srca_demo.field_entry_detail d USING (field_entry_id)
    WHERE e.field_entry_id = $1 ${lock ? 'FOR UPDATE OF e' : ''}`, [id])).rows[0];
  if (!root) return null;
  const evidence = ids((await db.query('SELECT evidence_id FROM srca_demo.evidence WHERE field_entry_id=$1', [id])).rows, 'evidence_id');
  const consents = ids((await db.query(
    'SELECT consent_id FROM srca_demo.consent WHERE field_entry_id=$1 OR evidence_id = ANY($2::bigint[])', [id, evidence])).rows, 'consent_id');
  const photos = ids((await db.query('SELECT photo_id FROM srca_demo.field_photo_link WHERE field_entry_id=$1', [id])).rows, 'photo_id');
  // A story is OWNED by this report when no other report is linked to it. Owned stories are deleted with
  // the report (they were written from its private content). A story shared with another report is kept.
  const linked = ids((await db.query('SELECT story_id FROM srca_demo.field_story_link WHERE field_entry_id=$1', [id])).rows, 'story_id');
  const ownedStories = []; const sharedStories = [];
  for (const storyId of linked) {
    const others = (await db.query('SELECT count(*)::int n FROM srca_demo.field_story_link WHERE story_id=$1 AND field_entry_id<>$2', [storyId, id])).rows[0].n;
    (others ? sharedStories : ownedStories).push(storyId);
  }
  const counts = {};
  for (const [name, table] of [['uploads', 'file_upload'], ['conflicts', 'sync_conflict'], ['results', 'field_result']]) {
    counts[name] = ids((await db.query(`SELECT count(*) AS n FROM srca_demo.${table} WHERE field_entry_id=$1`, [id])).rows, 'n')[0];
  }
  return {
    root, evidence, consents, photos, ownedStories, sharedStories, counts,
    label: { type: 'Field report', title: root.title || 'Field report', id: String(id), status: root.field_review_status },
    state: { status: root.field_review_status, evidence, consents, photos, ownedStories, sharedStories, counts },
    consequences: [
      'The report details, notes and private reference.',
      `${plural(evidence.length, 'private photo or receipt', 'private photos and receipts')} (the image data is erased).`,
      `${plural(consents.length, 'permission record', 'permission records')} for this report.`,
      ownedStories.length ? `${plural(ownedStories.length, 'story', 'stories')} written from this report, with their permissions and photos.` : 'No stories are owned by this report.',
      sharedStories.length ? `${plural(sharedStories.length, 'story', 'stories')} shared with other reports will be KEPT; only the link to this report is removed.` : null,
      'It stops counting in dashboard and public totals.',
    ].filter(Boolean),
  };
}

async function planStory(db, id, lock) {
  const root = (await db.query(
    `SELECT story_id, story_title, story_publication_status FROM srca_demo.story WHERE story_id=$1 ${lock ? 'FOR UPDATE' : ''}`, [id])).rows[0];
  if (!root) return null;
  const consents = ids((await db.query('SELECT consent_id FROM srca_demo.consent WHERE story_id=$1', [id])).rows, 'consent_id');
  const slots = (await db.query(
    "SELECT content_id, content_photo_id FROM srca_demo.content WHERE content_story_id=$1 AND content_id LIKE 'photo-story-%'", [id])).rows;
  const sharedContent = ids((await db.query(
    "SELECT content_id FROM srca_demo.content WHERE content_story_id=$1 AND content_id NOT LIKE 'photo-story-%'", [id])).rows, 'content_id');
  const fieldLinks = ids((await db.query('SELECT field_entry_id FROM srca_demo.field_story_link WHERE story_id=$1', [id])).rows, 'field_entry_id');
  const projectLinks = ids((await db.query('SELECT project_id FROM srca_demo.project_story_link WHERE story_id=$1', [id])).rows, 'project_id');
  return {
    root, consents, slots, sharedContent, fieldLinks, projectLinks,
    label: { type: 'Story', title: root.story_title || 'Story', id: String(id), status: root.story_publication_status },
    state: { status: root.story_publication_status, consents, slots: slots.map((s) => [s.content_id, s.content_photo_id]), sharedContent, fieldLinks, projectLinks },
    consequences: [
      'The story title and text.',
      `${plural(consents.length, 'permission record', 'permission records')} for this story.`,
      slots.length ? `${plural(slots.length, 'photo slot', 'photo slots')} for this story, and its photo data if no other page uses the photo.` : 'No photo slots belong to this story.',
      fieldLinks.length || projectLinks.length ? 'The links to its field report(s) and project. The report and project themselves are KEPT.' : null,
      sharedContent.length ? 'Website text that mentioned this story is KEPT; only its link to the story is removed.' : null,
      'It disappears from the public stories list immediately.',
    ].filter(Boolean),
  };
}

async function planInquiry(db, id, lock) {
  const root = (await db.query(
    `SELECT inquiry_id, first_name, inquiry_submitted_at FROM srca_demo.inquiry WHERE inquiry_id=$1 ${lock ? 'FOR UPDATE' : ''}`, [id])).rows[0];
  if (!root) return null;
  const counts = {};
  for (const [name, table] of [['interests', 'inquiry_support_interest'], ['pillars', 'inquiry_pillar'], ['removalRequests', 'inquiry_removal_request'], ['notices', 'local_notification_outbox']]) {
    counts[name] = Number(ids((await db.query(`SELECT count(*) AS n FROM srca_demo.${table} WHERE inquiry_id=$1`, [id])).rows, 'n')[0]);
  }
  const when = root.inquiry_submitted_at ? new Date(root.inquiry_submitted_at).toISOString().slice(0, 10) : 'unknown date';
  return {
    root, counts,
    label: { type: 'Inquiry', title: `${root.first_name || 'Visitor'} · received ${when}`, id: String(id) },
    state: { counts, submitted: when },
    consequences: [
      'The inquiry: name, email, phone, organization, location and message.',
      `${plural(counts.interests, 'support interest', 'support interests')}, ${plural(counts.removalRequests, 'assignment request', 'assignment requests')} and ${plural(counts.notices, 'saved notification preview', 'saved notification previews')}.`,
      'Staff accounts and other inquiries are KEPT.',
    ],
  };
}

const PLANNERS = { field: planField, story: planStory, inquiry: planInquiry };

// ---------------------------------------------------------------------------------------------
// Deleting. Every helper runs inside the caller's transaction.
// ---------------------------------------------------------------------------------------------

// A photo (and its image data) is removed only when nothing else uses it.
async function deletePhotoIfUnused(db, photoId) {
  if (!photoId) return false;
  const used = await db.query(`
    SELECT 1 WHERE EXISTS (SELECT 1 FROM srca_demo.content WHERE content_photo_id=$1)
                OR EXISTS (SELECT 1 FROM srca_demo.project_photo_link WHERE photo_id=$1)
                OR EXISTS (SELECT 1 FROM srca_demo.field_photo_link WHERE photo_id=$1)
                OR EXISTS (SELECT 1 FROM srca_demo.file_upload WHERE photo_id=$1)`, [photoId]);
  if (used.rowCount) return false;
  await db.query('DELETE FROM srca_demo.consent WHERE photo_id=$1', [photoId]);
  await db.query("DELETE FROM srca_demo.local_media_review WHERE media_kind='photo' AND media_id=$1", [photoId]);
  await db.query('DELETE FROM srca_demo.photo WHERE photo_id=$1', [photoId]); // photo_image goes with it (ON DELETE CASCADE)
  return true;
}

async function deleteStoryRows(db, plan) {
  const id = plan.root.story_id;
  await db.query("DELETE FROM srca_demo.content WHERE content_story_id=$1 AND content_id LIKE 'photo-story-%'", [id]);
  // Other website content that merely points at the story is kept; it just stops pointing at it.
  await db.query("UPDATE srca_demo.content SET content_story_id=NULL WHERE content_story_id=$1", [id]);
  await db.query('DELETE FROM srca_demo.consent WHERE story_id=$1', [id]);
  await db.query("DELETE FROM srca_demo.local_media_review WHERE media_kind='story' AND media_id=$1", [id]);
  await db.query('DELETE FROM srca_demo.field_story_link WHERE story_id=$1', [id]);
  await db.query('DELETE FROM srca_demo.project_story_link WHERE story_id=$1', [id]);
  await db.query('DELETE FROM srca_demo.story WHERE story_id=$1', [id]);
  for (const slot of plan.slots) await deletePhotoIfUnused(db, slot.content_photo_id);
}

async function deleteField(db, plan) {
  const id = plan.root.field_entry_id;
  for (const storyId of plan.ownedStories) {
    const story = await planStory(db, storyId, true);
    if (story) await deleteStoryRows(db, story);
  }
  await db.query('DELETE FROM srca_demo.field_story_link WHERE field_entry_id=$1', [id]); // shared stories: unlink only
  await db.query('DELETE FROM srca_demo.field_photo_link WHERE field_entry_id=$1', [id]);
  for (const photoId of plan.photos) await deletePhotoIfUnused(db, photoId);
  await db.query('DELETE FROM srca_demo.evidence WHERE field_entry_id=$1', [id]); // evidence_image and evidence consent cascade
  await db.query('DELETE FROM srca_demo.file_upload WHERE field_entry_id=$1', [id]);
  await db.query('DELETE FROM srca_demo.sync_conflict WHERE field_entry_id=$1', [id]);
  await db.query('DELETE FROM srca_demo.field_result WHERE field_entry_id=$1', [id]);
  await db.query('DELETE FROM srca_demo.consent WHERE field_entry_id=$1', [id]);
  // Keep only the phone's random retry ID so an old queued copy is refused, not re-created.
  if (plan.root.client_id) {
    await db.query('INSERT INTO srca_demo.deleted_field_report (client_id) VALUES ($1) ON CONFLICT DO NOTHING', [plan.root.client_id]);
  }
  await db.query('DELETE FROM srca_demo.field_entry_detail WHERE field_entry_id=$1', [id]);
  await db.query('DELETE FROM srca_demo.field_entry WHERE field_entry_id=$1', [id]);
}

async function deleteInquiry(db, plan) {
  const id = plan.root.inquiry_id;
  for (const table of ['inquiry_support_interest', 'inquiry_pillar', 'inquiry_removal_request', 'local_notification_outbox']) {
    await db.query(`DELETE FROM srca_demo.${table} WHERE inquiry_id=$1`, [id]);
  }
  await db.query('DELETE FROM srca_demo.inquiry WHERE inquiry_id=$1', [id]);
}

const DELETERS = { field: deleteField, story: deleteStoryRows, inquiry: deleteInquiry };

// ---------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------

module.exports = (express, pool, requireStaff, sameOrigin) => {
  const router = express.Router();

  // Server-side Admin check (the capability is also sent to the browser, but this is the real gate).
  function adminOnly(req, res, next) {
    if (normalizeRole(req.localStaff?.staff_role) !== 'Admin') return sendError(res, 403, 'Only an Admin can permanently delete records.');
    next();
  }
  function checkRequest(req, res, next) {
    if (!sameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    const spec = KINDS[req.params.kind];
    // Field report and story IDs are validated by their own format before touching the database.
    const okId = req.params.kind === 'field' ? /^\d{1,18}$/.test(req.params.id) : typeof req.params.id === 'string' && req.params.id.length > 0 && req.params.id.length <= 100;
    if (!spec || !okId) return sendError(res, 404, 'Record not found.');
    next();
  }
  const guards = [requireStaff, adminOnly, checkRequest];

  // Step 1: the Admin confirmed this is the right record. Nothing is deleted.
  router.post('/staff/permanent-deletions/:kind/:id/prepare', ...guards, express.json({ limit: '1kb' }), async (req, res) => {
    if (req.body?.confirmed !== true) return sendError(res, 400, 'Confirm that this is the record you mean.');
    try {
      const plan = await PLANNERS[req.params.kind](pool, req.params.id, false);
      if (!plan) return sendError(res, 404, 'Record not found. It may already be deleted.');
      const token = randomBytes(32).toString('base64url');
      const expires = (await pool.query(`
        INSERT INTO srca_demo.deletion_confirmation (token_hash, record_kind, record_id, staff_id, session_key, state_hash, expires_at)
        VALUES ($1,$2,$3,$4,$5,$6, now() + ($7 || ' minutes')::interval) RETURNING expires_at`,
        [sha256(token), req.params.kind, req.params.id, req.localStaff.staff_id, req.sessionKey || '', sha256(JSON.stringify(plan.state)), String(TOKEN_LIFETIME_MINUTES)])).rows[0].expires_at;
      await pool.query("DELETE FROM srca_demo.deletion_confirmation WHERE expires_at < now() - interval '1 day'");
      res.set('Cache-Control', 'no-store').json({ token, label: plan.label, consequences: plan.consequences, expiresAt: expires });
    } catch (error) { databaseError(res, error, 'The deletion could not be prepared.'); }
  });

  // Step 2: typed DELETE + valid token. All-or-nothing.
  router.delete('/staff/permanent-deletions/:kind/:id', ...guards, express.json({ limit: '1kb' }), async (req, res) => {
    const { token, confirmation } = req.body || {};
    if (confirmation !== 'DELETE') return sendError(res, 400, 'Type DELETE exactly to confirm.');
    if (typeof token !== 'string' || token.length < 20 || token.length > 200) return sendError(res, 400, 'The confirmation is missing. Start again.');
    const { kind, id } = req.params;
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const plan = await PLANNERS[kind](client, id, true); // locks the record: concurrent changes wait
      if (!plan) { await client.query('ROLLBACK'); return sendError(res, 404, 'Record not found. It may already be deleted.'); }
      const row = (await client.query('SELECT * FROM srca_demo.deletion_confirmation WHERE token_hash=$1 FOR UPDATE', [sha256(token)])).rows[0];
      const refuse = async (status, message) => { await client.query('ROLLBACK'); return sendError(res, status, message); };
      if (!row) return refuse(403, 'This confirmation is not valid. Start again.');
      if (row.record_kind !== kind || row.record_id !== id) return refuse(403, 'This confirmation is for a different record. Start again.');
      if (row.staff_id !== req.localStaff.staff_id || row.session_key !== (req.sessionKey || '')) return refuse(403, 'This confirmation belongs to a different sign-in. Start again.');
      if (row.used_at) return refuse(409, 'This confirmation was already used.');
      if (new Date(row.expires_at) <= new Date()) return refuse(410, 'This confirmation expired. Start again.');
      if (row.state_hash !== sha256(JSON.stringify(plan.state))) return refuse(409, 'This record changed after you confirmed it. Review it and start again.');
      await client.query('UPDATE srca_demo.deletion_confirmation SET used_at = now() WHERE token_hash=$1', [row.token_hash]);
      await DELETERS[kind](client, plan);
      // Minimal audit: who, what kind, which ID, when. Never any of the deleted content.
      await writeAudit(client, { actorId: req.localStaff.staff_id, action: 'permanent_delete', entityType: KINDS[kind].auditType, entityId: id });
      await client.query('COMMIT');
      res.set('Cache-Control', 'no-store').json({ deleted: true, type: plan.label.type, id: plan.label.id });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      databaseError(res, error, 'The record could not be deleted. Nothing was removed.');
    } finally { client?.release(); }
  });

  return router;
};
module.exports.planners = PLANNERS;
