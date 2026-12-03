// Only the existing homepage lead-photo area uses this upload workflow.
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const sharp = require("sharp");
const { normalizeRole } = require("./local-permissions");
const { sendError, databaseError } = require("./api-errors");

const uploadRoot = path.resolve(__dirname, ".local-uploads/simple-site");
const slotId = "simple-site-home-photo";
const pageId = "simple-site-home";
const maximumBytes = 8 * 1024 * 1024;
function problem(status, message) {
  return Object.assign(new Error(message), { statusCode: status });
}
function filePath(key) {
  if (typeof key !== "string" || !/^[a-f0-9-]+\.webp$/.test(key)) return null;
  return path.join(uploadRoot, key);
}
async function selectedPhoto(db) {
  return (
    (
      await db.query(
        `SELECT p.* FROM srca_demo.content c
    JOIN srca_demo.photo p ON p.photo_id=c.content_photo_id WHERE c.content_id=$1`,
        [slotId],
      )
    ).rows[0] || null
  );
}
async function consentState(db, photo) {
  const consent = (
    await db.query(
      `SELECT consent_id,subject_ref,guardian_required,guardian_ref,
    recorded_by_staff_id,decision,recorded_at,method,withdrawn_at
    FROM srca_demo.consent WHERE photo_id=$1 ORDER BY consent_id`,
      [photo.photo_id],
    )
  ).rows;
  const attestation = (
    await db.query(
      `SELECT details FROM srca_demo.audit_log
    WHERE entity_type='photo' AND entity_id=$1 AND action='homepage_photo_uploaded'
    ORDER BY occurred_at DESC LIMIT 1`,
      [photo.photo_id],
    )
  ).rows[0];
  let metadata;
  try {
    metadata = JSON.parse(attestation?.details || "null");
  } catch {}
  const valid =
    metadata?.permissionConfirmed === true &&
    Number.isInteger(metadata.peopleCount) &&
    metadata.peopleCount === consent.length &&
    new Set(consent.map((row) => row.subject_ref)).size === consent.length &&
    consent.every(
      (row) =>
        row.subject_ref &&
        row.decision === "granted" &&
        row.recorded_at &&
        row.recorded_by_staff_id &&
        row.method &&
        !row.withdrawn_at &&
        (row.guardian_required === false ||
          (row.guardian_required === true && row.guardian_ref)),
    );
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        alt: photo.photo_alt_text,
        key: photo.photo_stored_file_key,
        consent,
        metadata,
      }),
    )
    .digest("hex");
  return { valid, fingerprint };
}
// What staff recorded about permission for this photo, shown beside it in the admin portal.
async function permissionSummary(db, photo) {
  const people = (await db.query(
    `SELECT subject_ref, guardian_required, guardian_ref, decision, withdrawn_at
     FROM srca_demo.consent WHERE photo_id=$1 ORDER BY consent_id`, [photo.photo_id])).rows;
  const attestation = (await db.query(
    `SELECT details FROM srca_demo.audit_log WHERE entity_type='photo' AND entity_id=$1
     AND action='homepage_photo_uploaded' ORDER BY occurred_at DESC LIMIT 1`, [photo.photo_id])).rows[0];
  let recorded = null;
  try { recorded = JSON.parse(attestation?.details || 'null'); } catch { /* unreadable note: treat as not recorded */ }
  // Names and private references are deliberately NOT returned: Admins see whether permission
  // is complete, and the private references stay in the database.
  const children = people.filter(row => row.guardian_required === true);
  return {
    permissionConfirmed: recorded?.permissionConfirmed === true,
    peopleShown: people.length,
    childrenShown: children.length,
    allPermissionsGranted: people.every(row => row.decision === 'granted' && !row.withdrawn_at),
    allGuardiansRecorded: children.every(row => Boolean(row.guardian_ref)),
  };
}
async function readHomepagePhoto(db) {
  const photo = await selectedPhoto(db);
  if (
    !photo ||
    photo.photo_publication_status !== "published" ||
    !photo.photo_published_at ||
    photo.photo_withdrawn_at ||
    !photo.photo_alt_text?.trim() ||
    !filePath(photo.photo_stored_file_key)
  )
    return null;
  const selectedSlot = (
    await db.query(
      "SELECT content_publication_state,content_withdrawn_at FROM srca_demo.content WHERE content_id=$1 AND content_photo_id=$2",
      [slotId, photo.photo_id],
    )
  ).rows[0];
  if (
    selectedSlot?.content_publication_state !== "published" ||
    selectedSlot.content_withdrawn_at
  )
    return null;
  const state = await consentState(db, photo);
  const review = (
    await db.query(
      `SELECT consent_fingerprint FROM srca_demo.local_media_review
    WHERE media_kind='photo' AND media_id=$1`,
      [photo.photo_id],
    )
  ).rows[0];
  if (!state.valid || review?.consent_fingerprint !== state.fingerprint)
    return null;
  return {
    id: photo.photo_id,
    url: "/api/public/site-photo",
    alt: photo.photo_alt_text,
  };
}
async function audit(
  db,
  staffId,
  action,
  entityType,
  entityId,
  details = null,
) {
  await db.query(
    `INSERT INTO srca_demo.audit_log(audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at,details)
    VALUES ($1,$2,$3,$4,$5,clock_timestamp(),$6)`,
    [
      randomUUID(),
      staffId,
      action,
      entityType,
      entityId,
      details && JSON.stringify(details),
    ],
  );
}
function metadataErrors(body) {
  if (
    !body ||
    typeof body.alt !== "string" ||
    !body.alt.trim() ||
    body.alt.length > 500
  )
    return "Describe the image in 1–500 characters.";
  if (body.permissionConfirmed !== true)
    return "Confirm that SR&C has permission to share this image.";
  if (
    !Object.hasOwn(body, "expectedPhotoId") ||
    !(body.expectedPhotoId === null || typeof body.expectedPhotoId === "string")
  )
    return "Reload the current photo before replacing it.";
  if (!Array.isArray(body.people) || body.people.length > 30)
    return "Record permission for each person shown (maximum 30).";
  const references = new Set();
  for (const person of body.people) {
    if (
      !person ||
      typeof person.reference !== "string" ||
      !person.reference.trim() ||
      person.reference.length > 200 ||
      typeof person.isChild !== "boolean" ||
      references.has(person.reference.trim())
    )
      return "Enter a different name or private reference for each person shown.";
    if (
      person.isChild &&
      (typeof person.guardianReference !== "string" ||
        !person.guardianReference.trim() ||
        person.guardianReference.length > 200)
    )
      return "Record the guardian reference for each child shown.";
    references.add(person.reference.trim());
  }
  if (
    typeof body.image !== "string" ||
    !body.image.length ||
    body.image.length > Math.ceil(maximumBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(body.image) ||
    body.image.length % 4 !== 0
  )
    return "Choose a JPEG, PNG or WebP image under 8 MB.";
  return null;
}

module.exports = function homepagePhoto(
  express,
  pool,
  requireStaff,
  sameOrigin,
) {
  const router = express.Router();
  function admin(req, res, next) {
    if (normalizeRole(req.localStaff?.staff_role) !== "Admin")
      return sendError(
        res,
        403,
        "Only an Admin can change the homepage photo.",
      );
    next();
  }
  function origin(req, res, next) {
    if (!sameOrigin(req, req.headers.origin))
      return sendError(res, 403, "Request origin could not be verified.");
    next();
  }
  router.get(
    "/staff/homepage-photo",
    requireStaff,
    admin,
    async (_req, res) => {
      try {
        const current = await selectedPhoto(pool);
        const publicPhoto = await readHomepagePhoto(pool);
        res
          .set("Cache-Control", "no-store")
          .json({
            photo: current
              ? {
                  id: current.photo_id,
                  alt: current.photo_alt_text,
                  url: publicPhoto?.url || null,
                  permissions: await permissionSummary(pool, current),
                }
              : null,
          });
      } catch (error) {
        databaseError(
          res,
          error,
          "The current homepage photo could not be loaded.",
        );
      }
    },
  );
  router.post(
    "/staff/homepage-photo",
    requireStaff,
    admin,
    origin,
    express.json({ limit: "12mb" }),
    async (req, res) => {
      const error = metadataErrors(req.body);
      if (error) return sendError(res, 400, error);
      const body = req.body;
      let image;
      try {
        const bytes = Buffer.from(body.image, "base64");
        if (bytes.length > maximumBytes)
          return sendError(res, 413, "Choose an image under 8 MB.");
        const decoder = sharp(bytes, {
          limitInputPixels: 40000000,
          failOn: "warning",
        });
        const metadata = await decoder.metadata();
        if (
          !["jpeg", "png", "webp"].includes(metadata.format) ||
          (metadata.pages || 1) !== 1
        )
          return sendError(
            res,
            400,
            "Choose a single JPEG, PNG or WebP image.",
          );
        // Re-encoding strips EXIF/location metadata and limits download size.
        image = await decoder
          .rotate()
          .resize({
            width: 1600,
            height: 1600,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 80 })
          .toBuffer();
      } catch {
        return sendError(
          res,
          400,
          "This image could not be read. Choose a different JPEG, PNG or WebP file.",
        );
      }
      let db;
      let writtenFile;
      try {
        db = await pool.connect();
        await db.query("BEGIN");
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          slotId,
        ]);
        const current = await selectedPhoto(db);
        if ((current?.photo_id || null) !== body.expectedPhotoId)
          throw problem(
            409,
            "The homepage photo changed. Reload it before replacing it.",
          );
        const id = randomUUID();
        const key = id + ".webp";
        await fs.mkdir(uploadRoot, { recursive: true, mode: 0o700 });
        writtenFile = filePath(key);
        await fs.writeFile(writtenFile, image, { mode: 0o600, flag: "wx" });
        await db.query(
          `INSERT INTO srca_demo.photo(photo_id,photo_alt_text,photo_file_name,photo_mime_type,
        photo_stored_file_key,photo_publication_status,photo_published_at)
        VALUES ($1,$2,$3,'image/webp',$3,'published',clock_timestamp())`,
          [id, body.alt.trim(), key],
        );
        for (const person of body.people) {
          await db.query(
            `INSERT INTO srca_demo.consent(consent_id,photo_id,subject_ref,guardian_required,guardian_ref,
          recorded_by_staff_id,decision,recorded_at,method)
          VALUES ($1,$2,$3,$4,$5,$6,'granted',clock_timestamp(),'Admin confirmed documented permission for homepage publication')`,
            [
              randomUUID(),
              id,
              person.reference.trim(),
              person.isChild,
              person.isChild ? person.guardianReference.trim() : null,
              req.localStaff.staff_id,
            ],
          );
        }
        await audit(
          db,
          req.localStaff.staff_id,
          "homepage_photo_uploaded",
          "photo",
          id,
          { permissionConfirmed: true, peopleCount: body.people.length },
        );
        const photo = (
          await db.query("SELECT * FROM srca_demo.photo WHERE photo_id=$1", [
            id,
          ])
        ).rows[0];
        const state = await consentState(db, photo);
        await db.query(
          `INSERT INTO srca_demo.local_media_review(media_kind,media_id,reviewed_by_staff_id,consent_fingerprint)
        VALUES ('photo',$1,$2,$3)`,
          [id, req.localStaff.staff_id, state.fingerprint],
        );
        await db.query(
          `INSERT INTO srca_demo.page(page_id,page_key,page_name,url_slug)
        VALUES ($1,$1,'Homepage','/') ON CONFLICT (page_key) DO NOTHING`,
          [pageId],
        );
        await db.query(
          `INSERT INTO srca_demo.content(content_id,page_id,section_key,content_type,content_title,content_photo_id,
        content_publication_state,content_published_at,content_published_by_staff_id)
        VALUES ($1,(SELECT page_id FROM srca_demo.page WHERE page_key=$2),'hero-photo','photo','Homepage lead photo',$3,'published',clock_timestamp(),$4)
        ON CONFLICT (content_id) DO UPDATE SET content_photo_id=EXCLUDED.content_photo_id,
          content_publication_state='published',content_published_at=clock_timestamp(),content_published_by_staff_id=EXCLUDED.content_published_by_staff_id,
          content_withdrawn_at=NULL,content_withdrawn_by_staff_id=NULL`,
          [slotId, pageId, id, req.localStaff.staff_id],
        );
        await audit(
          db,
          req.localStaff.staff_id,
          "homepage_photo_selected",
          "content",
          slotId,
          { photoId: id, previousPhotoId: current?.photo_id || null },
        );
        await db.query("COMMIT");
        writtenFile = null;
        res
          .status(201)
          .set("Cache-Control", "no-store")
          .json({
            saved: true,
            photo: { id, url: "/api/public/site-photo", alt: body.alt.trim() },
          });
      } catch (error) {
        if (db) await db.query("ROLLBACK").catch(() => {});
        if (writtenFile) await fs.unlink(writtenFile).catch(() => {});
        if (error.statusCode) sendError(res, error.statusCode, error.message);
        else
          databaseError(res, error, "The homepage photo could not be saved.");
      } finally {
        if (db) db.release();
      }
    },
  );
  router.delete(
    "/staff/homepage-photo",
    requireStaff,
    admin,
    origin,
    express.json({ limit: "2kb" }),
    async (req, res) => {
      if (
        req.body?.confirm !== true ||
        !Object.hasOwn(req.body, "expectedPhotoId")
      )
        return sendError(res, 400, "Confirm removal of the homepage photo.");
      let db;
      try {
        db = await pool.connect();
        await db.query("BEGIN");
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          slotId,
        ]);
        const current = await selectedPhoto(db);
        if ((current?.photo_id || null) !== req.body.expectedPhotoId)
          throw problem(
            409,
            "The homepage photo changed. Reload it before removing it.",
          );
        await db.query(
          `UPDATE srca_demo.content SET content_photo_id=NULL,content_publication_state='withdrawn',
        content_withdrawn_at=clock_timestamp(),content_withdrawn_by_staff_id=$2 WHERE content_id=$1`,
          [slotId, req.localStaff.staff_id],
        );
        await audit(
          db,
          req.localStaff.staff_id,
          "homepage_photo_removed",
          "content",
          slotId,
          { photoId: current?.photo_id || null },
        );
        await db.query("COMMIT");
        res.status(204).end();
      } catch (error) {
        if (db) await db.query("ROLLBACK").catch(() => {});
        if (error.statusCode) sendError(res, error.statusCode, error.message);
        else
          databaseError(res, error, "The homepage photo could not be removed.");
      } finally {
        if (db) db.release();
      }
    },
  );
  // Admins can view and download the stored photo (even if it is not currently public) to reuse it.
  router.get("/staff/homepage-photo/image", requireStaff, admin, async (req, res) => {
    try {
      const photo = await selectedPhoto(pool);
      const file = photo && filePath(photo.photo_stored_file_key);
      if (!file) return sendError(res, 404, "There is no stored homepage photo.");
      if (req.query.download === "1") {
        await audit(pool, req.localStaff.staff_id, "homepage_photo_downloaded", "photo", photo.photo_id);
      }
      res.set({
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Type": "image/webp",
        ...(req.query.download === "1" ? { "Content-Disposition": 'attachment; filename="srca-homepage-photo.webp"' } : {}),
      });
      res.sendFile(file, (error) => {
        if (error && !res.headersSent) sendError(res, 404, "The homepage photo is unavailable.");
      });
    } catch (error) {
      databaseError(res, error, "The homepage photo is unavailable.");
    }
  });
  router.get("/public/site-photo", async (_req, res) => {
    try {
      const publicPhoto = await readHomepagePhoto(pool);
      if (!publicPhoto)
        return sendError(res, 404, "No approved homepage photo is available.");
      const photo = await selectedPhoto(pool);
      if (photo?.photo_id !== publicPhoto.id)
        return sendError(
          res,
          404,
          "The homepage photo changed. Reload the page.",
        );
      const file = filePath(photo.photo_stored_file_key);
      res.set({
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Type": "image/webp",
      });
      res.sendFile(file, (error) => {
        if (error && !res.headersSent)
          sendError(res, 404, "The homepage photo is unavailable.");
      });
    } catch (error) {
      databaseError(res, error, "The homepage photo is unavailable.");
    }
  });
  return router;
};
module.exports.readHomepagePhoto = readHomepagePhoto;
