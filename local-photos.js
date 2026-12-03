// Photos for public pages: one photo per "slot" (a project, business or story).
// A slot is a row in the existing content table whose content_photo_id points at the
// existing photo row; the image bytes live in photo_image (PostgreSQL), never on disk.
// Lifecycle: upload (private draft) -> Admin confirms permissions and publishes -> public.
// Withdrawing, removing, replacing, or withdrawn permission closes public access at once,
// because the public image endpoint re-checks everything on every request.
const { randomUUID } = require('node:crypto');
const { sendError, databaseError } = require('./api-errors');
const { normalizeRole } = require('./local-permissions');
const { normalizeImage, acceptImageUpload, sendImage } = require('./photo-store');

// What kind of thing a photo can belong to, and the content column + target table for it.
const SLOT_KINDS = {
  project: { column: 'content_project_id', table: 'project', key: 'project_id' },
  business: { column: 'content_business_id', table: 'business', key: 'map_business_id' },
  story: { column: 'content_story_id', table: 'story', key: 'story_id' },
};
const slotContentId = (kind, targetId) => `photo-${kind}-${targetId}`;

// ---- permission details sent by the browser ---------------------------------------------------
function parsePeople(text) {
  let people;
  try { people = JSON.parse(text || '[]'); } catch { return null; }
  if (!Array.isArray(people) || people.length > 30) return null;
  const seen = new Set();
  for (const person of people) {
    const reference = typeof person?.reference === 'string' ? person.reference.trim() : '';
    if (!reference || reference.length > 200 || seen.has(reference) || typeof person.isChild !== 'boolean') return null;
    if (person.isChild && !(typeof person.guardianReference === 'string' && person.guardianReference.trim() && person.guardianReference.length <= 200)) return null;
    seen.add(reference);
  }
  return people;
}

function uploadProblem(body, file) {
  if (!file) return 'Choose a photo to upload.';
  if (typeof body.alt !== 'string' || !body.alt.trim() || body.alt.length > 500) return 'Describe the photo in 1–500 characters.';
  if (body.permissionConfirmed !== 'true') return 'Confirm that SR&C has permission to share this photo.';
  if (parsePeople(body.people) === null) return 'Record permission for each person shown. Children need a guardian reference.';
  if (typeof body.expectedPhotoId !== 'string') return 'Reload the current photo before replacing it.';
  return null;
}

// ---- reading one slot ---------------------------------------------------------------------------
// Everything the public endpoint and the staff screen need to judge one slot.
async function loadSlot(db, kind, targetId) {
  const spec = SLOT_KINDS[kind];
  const target = await db.query(`SELECT 1 FROM srca_demo.${spec.table} WHERE ${spec.key} = $1`, [targetId]);
  if (!target.rowCount) return null;
  const { rows } = await db.query(
    `SELECT c.content_id, c.content_publication_state, c.content_withdrawn_at,
            p.photo_id, p.photo_alt_text, p.photo_publication_status, p.photo_published_at, p.photo_withdrawn_at,
            i.byte_size, i.sha256, i.width_px, i.height_px
     FROM srca_demo.content c
     JOIN srca_demo.photo p ON p.photo_id = c.content_photo_id
     LEFT JOIN srca_demo.photo_image i ON i.photo_id = p.photo_id
     WHERE c.content_id = $1`, [slotContentId(kind, targetId)]);
  const photo = rows[0];
  if (!photo) return { photo: null };
  const people = (await db.query(
    `SELECT guardian_required, guardian_ref, decision, withdrawn_at FROM srca_demo.consent WHERE photo_id = $1`, [photo.photo_id])).rows;
  const note = (await db.query(
    `SELECT details FROM srca_demo.audit_log WHERE entity_type = 'photo' AND entity_id = $1 AND action = 'photo_uploaded'
     ORDER BY occurred_at DESC LIMIT 1`, [photo.photo_id])).rows[0];
  let recorded = null;
  try { recorded = JSON.parse(note?.details || 'null'); } catch { /* unreadable note counts as no confirmation */ }
  const children = people.filter(row => row.guardian_required === true);
  const permissions = {
    permissionConfirmed: recorded?.permissionConfirmed === true,
    peopleShown: people.length,
    childrenShown: children.length,
    allPermissionsGranted: people.every(row => row.decision === 'granted' && !row.withdrawn_at),
    allGuardiansRecorded: children.every(row => Boolean(row.guardian_ref)),
  };
  const problems = [];
  if (!photo.sha256) problems.push('The image file is missing.');
  if (!photo.photo_alt_text?.trim()) problems.push('Add a description of the photo.');
  if (!permissions.permissionConfirmed) problems.push('Permission to share is not confirmed.');
  if (!permissions.allPermissionsGranted) problems.push('Permission is missing or withdrawn for someone shown.');
  if (!permissions.allGuardiansRecorded) problems.push('A guardian reference is missing for a child.');
  const isPublic = problems.length === 0 && photo.photo_publication_status === 'published' && Boolean(photo.photo_published_at) &&
    !photo.photo_withdrawn_at && photo.content_publication_state === 'published' && !photo.content_withdrawn_at;
  return { photo, permissions, problems, isPublic };
}

async function targetIsPublished(db, kind, targetId) {
  // A project must itself be published before its photo can show; the others are public by their own rules.
  if (kind !== 'project') return true;
  return (await db.query(`SELECT 1 FROM srca_demo.project WHERE project_id = $1 AND project_publication_status = 'published'`, [targetId])).rowCount > 0;
}

// Used by the public image endpoint and the public feed. Returns the photo only if every gate passes.
async function readPublicSlotPhoto(db, kind, targetId) {
  if (!SLOT_KINDS[kind]) return null;
  const slot = await loadSlot(db, kind, targetId);
  if (!slot?.isPublic || !(await targetIsPublished(db, kind, targetId))) return null;
  return { kind, targetId, alt: slot.photo.photo_alt_text, url: `/api/public/photos/${kind}/${encodeURIComponent(targetId)}/image` };
}

function staffView(kind, targetId, slot) {
  if (!slot?.photo) return { photo: null };
  const { photo } = slot;
  return { photo: {
    id: photo.photo_id, alt: photo.photo_alt_text, status: photo.photo_publication_status || 'draft',
    isPublic: slot.isPublic, problems: slot.problems, permissions: slot.permissions,
    bytes: photo.byte_size, width: photo.width_px, height: photo.height_px,
    previewUrl: `/api/staff/photos/${photo.photo_id}/image`,
  } };
}

module.exports = function localPhotos(express, pool, requireStaff, sameOrigin, permissions = {}) {
  const router = express.Router();
  const canRead = permissions.read || requireStaff;
  const canEdit = permissions.edit || requireStaff;
  const canPublish = permissions.publish || requireStaff;
  const canReview = permissions.review || requireStaff;
  const isAdmin = (staff) => normalizeRole(staff.staff_role) === 'Admin';

  function checkSlot(req, res, next) {
    if (!SLOT_KINDS[req.params.kind] || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(req.params.targetId)) return sendError(res, 404, 'Not found.');
    next();
  }
  function checkOrigin(req, res, next) {
    if (!sameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    next();
  }
  const audit = (db, staffId, action, photoId, details) => db.query(
    `INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at, details)
     VALUES ($1, $2, $3, 'photo', $4, clock_timestamp(), $5)`, [randomUUID(), staffId, action, photoId, details && JSON.stringify(details)]);

  // Run a change on one slot inside a transaction with a per-slot lock.
  async function changeSlot(req, res, failureMessage, change) {
    const { kind, targetId } = req.params;
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 2))', [slotContentId(kind, targetId)]);
      const slot = await loadSlot(client, kind, targetId);
      if (!slot) { await client.query('ROLLBACK'); return sendError(res, 404, 'Not found.'); }
      const done = await change(client, slot);
      if (done?.stop) { await client.query('ROLLBACK'); return sendError(res, done.status, done.message); }
      await client.query('COMMIT');
      return done.respond();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Photo slot:', error.code || 'DATABASE_ERROR');
      return databaseError(res, error, failureMessage);
    } finally { client?.release(); }
  }
  const stale = { stop: true, status: 409, message: 'The photo changed. Reload it and try again.' };

  // The things a photo can be attached to, for the staff picker (names only).
  router.get('/staff/photo-targets', canRead, async (_req, res) => {
    try {
      const [projects, businesses, stories] = await Promise.all([
        pool.query('SELECT project_id AS id, project_name AS name FROM srca_demo.project ORDER BY project_name'),
        pool.query('SELECT map_business_id AS id, map_business_name AS name FROM srca_demo.business ORDER BY map_business_name'),
        pool.query("SELECT story_id AS id, coalesce(story_title, story_id) AS name FROM srca_demo.story ORDER BY story_title"),
      ]);
      res.set('Cache-Control', 'no-store').json({ project: projects.rows, business: businesses.rows, story: stories.rows });
    } catch (error) { databaseError(res, error, 'The photo list could not be loaded.'); }
  });

  router.get('/staff/photo-slots/:kind/:targetId', canRead, checkSlot, async (req, res) => {
    try {
      const slot = await loadSlot(pool, req.params.kind, req.params.targetId);
      if (!slot) return sendError(res, 404, 'Not found.');
      res.set('Cache-Control', 'no-store').json({ ...staffView(req.params.kind, req.params.targetId, slot), canDownload: isAdmin(req.localStaff) });
    } catch (error) { databaseError(res, error, 'The photo could not be loaded.'); }
  });

  // Upload or replace. The new photo starts private; nothing is published here.
  router.post('/staff/photo-slots/:kind/:targetId', canEdit, checkOrigin, checkSlot, acceptImageUpload, async (req, res) => {
    const complaint = uploadProblem(req.body || {}, req.file);
    if (complaint) return sendError(res, 400, complaint);
    let image;
    try { image = await normalizeImage(req.file.buffer); }
    catch (error) { return sendError(res, error.statusCode || 400, error.message); }
    const people = parsePeople(req.body.people);
    const { kind, targetId } = req.params;
    const spec = SLOT_KINDS[kind];
    return changeSlot(req, res, 'The photo could not be saved. Your form is still filled in.', async (db, slot) => {
      if ((slot.photo?.photo_id || '') !== req.body.expectedPhotoId) return stale;
      const photoId = randomUUID();
      await db.query(
        `INSERT INTO srca_demo.photo (photo_id, photo_alt_text, photo_mime_type, photo_publication_status, photo_stored_file_key)
         VALUES ($1, $2, $3, 'draft', $4)`, [photoId, req.body.alt.trim(), image.mimeType, 'database:' + photoId]);
      await db.query(
        `INSERT INTO srca_demo.photo_image (photo_id, image_bytes, mime_type, byte_size, sha256, width_px, height_px)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`, [photoId, image.bytes, image.mimeType, image.byteSize, image.sha256, image.widthPx, image.heightPx]);
      for (const person of people) {
        await db.query(
          `INSERT INTO srca_demo.consent (consent_id, photo_id, subject_ref, guardian_required, guardian_ref, recorded_by_staff_id, decision, recorded_at, method)
           VALUES ($1, $2, $3, $4, $5, $6, 'granted', clock_timestamp(), 'Staff recorded documented permission with the photo upload')`,
          [randomUUID(), photoId, person.reference.trim(), person.isChild, person.isChild ? person.guardianReference.trim() : null, req.localStaff.staff_id]);
      }
      await audit(db, req.localStaff.staff_id, 'photo_uploaded', photoId, { permissionConfirmed: true, peopleCount: people.length, kind, targetId });
      if (slot.photo) {
        // Replacing: the old photo is withdrawn so it can never come back by accident.
        await db.query(`UPDATE srca_demo.photo SET photo_publication_status = 'withdrawn', photo_withdrawn_at = clock_timestamp() WHERE photo_id = $1`, [slot.photo.photo_id]);
      }
      await db.query(
        `INSERT INTO srca_demo.content (content_id, content_type, content_title, ${spec.column}, content_photo_id, content_publication_state)
         VALUES ($1, 'photo', $2, $3, $4, 'draft')
         ON CONFLICT (content_id) DO UPDATE SET content_photo_id = EXCLUDED.content_photo_id, content_publication_state = 'draft',
           content_withdrawn_at = NULL, content_withdrawn_by_staff_id = NULL`,
        [slotContentId(kind, targetId), `Photo for ${kind} ${targetId}`, targetId, photoId]);
      return { respond: () => res.status(201).set('Cache-Control', 'no-store').json({ saved: true, photo: { id: photoId } }) };
    });
  });

  // Publish: an Admin confirms permissions are complete. This is the only way a photo becomes public.
  router.post('/staff/photo-slots/:kind/:targetId/publish', canReview, canPublish, checkOrigin, checkSlot, express.json({ limit: '2kb' }), async (req, res) =>
    changeSlot(req, res, 'The photo could not be published.', async (db, slot) => {
      if (!slot.photo || slot.photo.photo_id !== req.body?.expectedPhotoId) return stale;
      if (slot.problems.length) return { stop: true, status: 409, message: slot.problems[0] };
      if (!(await targetIsPublished(db, req.params.kind, req.params.targetId))) return { stop: true, status: 409, message: 'Publish the project before publishing its photo.' };
      await db.query(`UPDATE srca_demo.photo SET photo_publication_status = 'published', photo_published_at = clock_timestamp(), photo_withdrawn_at = NULL WHERE photo_id = $1`, [slot.photo.photo_id]);
      await db.query(
        `UPDATE srca_demo.content SET content_publication_state = 'published', content_published_at = clock_timestamp(),
           content_published_by_staff_id = $2, content_withdrawn_at = NULL, content_withdrawn_by_staff_id = NULL WHERE content_id = $1`,
        [slotContentId(req.params.kind, req.params.targetId), req.localStaff.staff_id]);
      await audit(db, req.localStaff.staff_id, 'photo_published', slot.photo.photo_id);
      return { respond: () => res.status(204).end() };
    }));

  // Withdraw (keep the photo privately) or remove (unlink it from the slot). Both end public access immediately.
  async function withdraw(req, res, unlink) {
    return changeSlot(req, res, 'The photo could not be withdrawn.', async (db, slot) => {
      if (!slot.photo || slot.photo.photo_id !== req.body?.expectedPhotoId) return stale;
      await db.query(`UPDATE srca_demo.photo SET photo_publication_status = 'withdrawn', photo_withdrawn_at = clock_timestamp() WHERE photo_id = $1`, [slot.photo.photo_id]);
      await db.query(
        `UPDATE srca_demo.content SET content_publication_state = 'withdrawn', content_withdrawn_at = clock_timestamp(),
           content_withdrawn_by_staff_id = $2${unlink ? ', content_photo_id = NULL' : ''} WHERE content_id = $1`,
        [slotContentId(req.params.kind, req.params.targetId), req.localStaff.staff_id]);
      await audit(db, req.localStaff.staff_id, unlink ? 'photo_removed' : 'photo_withdrawn', slot.photo.photo_id);
      return { respond: () => res.status(204).end() };
    });
  }
  router.post('/staff/photo-slots/:kind/:targetId/withdraw', canPublish, checkOrigin, checkSlot, express.json({ limit: '2kb' }), (req, res) => withdraw(req, res, false));
  router.delete('/staff/photo-slots/:kind/:targetId', canEdit, canPublish, checkOrigin, checkSlot, express.json({ limit: '2kb' }), (req, res) => withdraw(req, res, true));

  // Staff preview and Admin download of any photo (even private ones).
  router.get('/staff/photos/:photoId/image', canRead, async (req, res) => {
    try {
      const { rows } = await pool.query('SELECT image_bytes, mime_type, byte_size, sha256 FROM srca_demo.photo_image WHERE photo_id = $1', [req.params.photoId]);
      if (!rows[0]) return sendError(res, 404, 'Photo not found.');
      if (req.query.download === '1') {
        if (!isAdmin(req.localStaff)) return sendError(res, 403, 'Only an Admin can download photos.');
        await audit(pool, req.localStaff.staff_id, 'photo_downloaded', req.params.photoId);
        return sendImage(res, rows[0], { downloadName: `srca-photo-${req.params.photoId.slice(0, 8)}.webp` });
      }
      sendImage(res, rows[0]);
    } catch (error) { databaseError(res, error, 'The photo could not be loaded.'); }
  });

  // Public: bytes are returned only while every gate passes (checked on every request, never cached).
  router.get('/public/photos/:kind/:targetId/image', checkSlot, async (req, res) => {
    try {
      const open = await readPublicSlotPhoto(pool, req.params.kind, req.params.targetId);
      if (!open) return sendError(res, 404, 'No approved photo is available.');
      const { rows } = await pool.query(
        `SELECT i.image_bytes, i.mime_type, i.byte_size, i.sha256 FROM srca_demo.content c
         JOIN srca_demo.photo_image i ON i.photo_id = c.content_photo_id WHERE c.content_id = $1`,
        [slotContentId(req.params.kind, req.params.targetId)]);
      sendImage(res, rows[0]); // "private, no-store": nothing keeps a copy after withdrawal
    } catch (error) { databaseError(res, error, 'The photo is unavailable.'); }
  });

  return router;
};
module.exports.readPublicSlotPhoto = readPublicSlotPhoto;
module.exports.SLOT_KINDS = SLOT_KINDS;
