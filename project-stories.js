// The project-story API uses Express and PostgreSQL to separate public stories from private notes and require review, consent and approved linked field reports.
// Project stories are separate from private field notes. Existing tables hold every record.
const { randomUUID, createHash } = require("node:crypto");
const { normalizeRole } = require("./local-permissions");
const { sendError, databaseError, recordId } = require("./api-errors");

// Read the normalized role from the authenticated staff record.
function role(staff) {
  return normalizeRole(staff?.staff_role);
}
// Create an error carrying an HTTP status for the route error handler.
function problem(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}
// Return whether the supplied text meets the allowed length and required-content rules.
function text(value, maximum) {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maximum
  );
}
// Return story field errors, including public-sharing permission and guardian references for children.
function storyErrors(body) {
  const fields = {};
  if (!text(body?.title, 200))
    fields.storyTitle = "Enter a story title (maximum 200 characters).";
  if (!text(body?.body, 5000))
    fields.storyBody = "Enter story text (maximum 5000 characters).";
  const consent = body?.consent;
  if (
    consent?.participant !== true ||
    consent?.publicShare !== true ||
    typeof consent?.involvesChild !== "boolean" ||
    typeof consent?.guardian !== "boolean"
  ) {
    fields.storyConsent = "Confirm permission to share this story publicly.";
  }
  if (!text(consent?.subjectRef, 200))
    fields.storySubject =
      "Enter the private permission reference for the people in this story.";
  if (
    consent?.involvesChild &&
    (consent.guardian !== true || !text(consent.guardianRef, 200))
  )
    fields.storyGuardian =
      "Record guardian permission and its private reference when a child is involved.";
  return fields;
}
// Insert an actor, action and entity audit record through the supplied database connection.
async function audit(db, staff, action, id, details) {
  await db.query(
    `INSERT INTO srca_demo.audit_log(audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at,details)
    VALUES ($1,$2,$3,'project_story',$4,clock_timestamp(),$5)`,
    [
      randomUUID(),
      staff.staff_id,
      action,
      id,
      details ? JSON.stringify(details) : null,
    ],
  );
}
// Validate and save a draft story, project links and consent using the caller's transaction.
async function createStory(
  db,
  staff,
  id,
  projectId,
  body,
  fieldEntryId = null,
) {
  const errors = storyErrors(body);
  if (Object.keys(errors).length)
    throw Object.assign(
      problem(400, "Please complete the story and its sharing permission."),
      { fields: errors },
    );
  if (
    !(
      await db.query("SELECT 1 FROM srca_demo.project WHERE project_id=$1", [
        projectId,
      ])
    ).rowCount
  )
    throw problem(400, "Choose an existing project.");
  await db.query(
    `INSERT INTO srca_demo.story(story_id,story_title,story_body,story_publication_status)
    VALUES ($1,$2,$3,'draft')`,
    [id, body.title.trim(), body.body.trim()],
  );
  await db.query(
    "INSERT INTO srca_demo.project_story_link(project_id,story_id,story_number) VALUES ($1,$2,1)",
    [projectId, id],
  );
  if (fieldEntryId)
    await db.query(
      "INSERT INTO srca_demo.field_story_link(field_entry_id,story_id,story_number) VALUES ($1,$2,1)",
      [fieldEntryId, id],
    );
  const consent = body.consent;
  await db.query(
    `INSERT INTO srca_demo.consent(consent_id,story_id,subject_ref,guardian_required,guardian_ref,recorded_by_staff_id,decision,recorded_at,method)
    VALUES ($1,$2,$3,$4,$5,$6,'granted',clock_timestamp(),'Public story permission confirmed by submitting staff')`,
    [
      randomUUID(),
      id,
      consent.subjectRef.trim(),
      consent.involvesChild,
      consent.involvesChild ? consent.guardianRef.trim() : null,
      staff.staff_id,
    ],
  );
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ projectId, body }))
    .digest("hex");
  await audit(db, staff, "project_story_submitted", id, {
    projectId,
    fieldEntryId: fieldEntryId ? String(fieldEntryId) : null,
    requestHash,
  });
  return id;
}

// Called inside the field entry's transaction so neither half can save alone.
// Create an optional draft story from a submitted field entry within the same transaction.
async function createFieldStory(db, staff, fieldEntryId, projectId, entry) {
  if (!entry.story) return null;
  const story = {
    title: entry.story.title,
    body: entry.story.body,
    consent: {
      participant: entry.consent?.participant,
      publicShare: entry.consent?.publicShare,
      involvesChild: entry.involvesChild,
      guardian: entry.consent?.guardian,
      subjectRef: entry.story.subjectRef,
      guardianRef: entry.story.guardianRef,
    },
  };
  return createStory(db, staff, randomUUID(), projectId, story, fieldEntryId);
}
// Read a story with its consent, audit and linked field state for review and stale-decision checks.
async function inspectStory(db, id) {
  const row = (
    await db.query(
      `SELECT s.*,p.project_id,p.project_name,p.pillar_code,a.actor_staff_id AS submitted_by,a.details
    FROM srca_demo.story s
    JOIN srca_demo.project_story_link link USING(story_id)
    JOIN srca_demo.project p USING(project_id)
    JOIN srca_demo.audit_log a ON a.entity_type='project_story' AND a.entity_id=s.story_id AND a.action='project_story_submitted'
    WHERE s.story_id=$1 ORDER BY a.occurred_at,link.project_story_link_id LIMIT 1`,
      [id],
    )
  ).rows[0];
  if (!row) return null;
  const consents = (
    await db.query(
      `SELECT consent_id,subject_ref,guardian_required,guardian_ref,recorded_by_staff_id,decision,recorded_at,method,withdrawn_at
    FROM srca_demo.consent WHERE story_id=$1 ORDER BY consent_id`,
      [id],
    )
  ).rows;
  const validConsent =
    consents.length > 0 &&
    consents.every(
      (consent) =>
        text(consent.subject_ref, 200) &&
        consent.decision === "granted" &&
        consent.recorded_at &&
        consent.recorded_by_staff_id &&
        !consent.withdrawn_at &&
        (consent.guardian_required === false ||
          (consent.guardian_required === true &&
            text(consent.guardian_ref, 200))),
    );
  const fieldLinks = (
    await db.query(
      `SELECT e.field_entry_id,e.field_review_status,e.field_reviewed_by_staff_id,e.entered_by_staff_id,e.field_public_release_at,d.public_share
    FROM srca_demo.field_story_link link JOIN srca_demo.field_entry e USING(field_entry_id)
    LEFT JOIN srca_demo.local_field_test_detail d USING(field_entry_id) WHERE link.story_id=$1 ORDER BY e.field_entry_id`,
      [id],
    )
  ).rows;
  const fieldReady = fieldLinks.every(
    (field) =>
      field.field_review_status === "approved" &&
      field.field_reviewed_by_staff_id &&
      field.field_public_release_at &&
      field.public_share === true,
  );
  // Names the linked field submissions so staff can see exactly which one blocks publishing.
  // Deliberately NOT part of the fingerprint below: it must not invalidate earlier reviews.
  const fieldReports = (
    await db.query(
      `SELECT e.field_entry_id,e.field_review_status,e.field_public_release_at,d.title,d.community,d.site,d.public_share
    FROM srca_demo.field_story_link link JOIN srca_demo.field_entry e USING(field_entry_id)
    LEFT JOIN srca_demo.local_field_test_detail d USING(field_entry_id) WHERE link.story_id=$1 ORDER BY e.field_entry_id`,
      [id],
    )
  ).rows.map((report) => ({
    id: String(report.field_entry_id),
    title: report.title || "Field report",
    community: report.community || "",
    site: report.site || "",
    status: report.field_review_status,
    reason:
      report.field_review_status === "rejected"
        ? "rejected"
        : report.field_review_status !== "approved"
          ? "pending"
          : report.field_public_release_at && report.public_share === true
            ? null
            : "not_public",
  }));
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        title: row.story_title,
        body: row.story_body,
        projectId: row.project_id,
        consents,
        fieldLinks,
      }),
    )
    .digest("hex");
  const review = (
    await db.query(
      "SELECT consent_fingerprint FROM srca_demo.local_media_review WHERE media_kind='story' AND media_id=$1",
      [id],
    )
  ).rows[0];
  return {
    row,
    consents,
    fieldLinks,
    fieldReports,
    validConsent,
    fieldReady,
    fingerprint,
    reviewed: review?.consent_fingerprint === fingerprint,
  };
}
// Plain-language reason a field-linked story cannot publish, naming each blocking submission.
// Turn blocked linked field-report states into an explanation for the reviewer.
function blockedFieldReportMessage(reports) {
  const blocked = reports.filter((report) => report.reason);
  if (!blocked.length)
    return "The linked field report must be approved for public sharing first.";
  const reasons = {
    pending: "has not been approved yet",
    rejected: "was rejected",
    not_public: "was approved but is not marked for public sharing",
  };
  const parts = blocked.map(
    (report) =>
      `the field submission \u201c${report.title}\u201d (#${report.id}, ${report.community} \u00b7 ${report.site}) ${reasons[report.reason]}`,
  );
  const needsApproval = blocked.some((report) => report.reason === "pending");
  const text = parts.join("; ");
  return (
    `This story cannot be published yet: ${text}.` +
    (needsApproval
      ? " Approve it under Field submissions, then publish this story."
      : "")
  );
}
// Return only the approved story display fields, excluding private consent references.
function publicStory(item) {
  return {
    id: item.row.story_id,
    title: item.row.story_title,
    body: item.row.story_body,
    projectId: item.row.project_id,
    projectName: item.row.project_name,
    pillar: item.row.pillar_code,
    publishedAt: item.row.story_published_at,
  };
}
// Require consent, field approval, review and current publication before a story can enter the public feed.
function publicReady(item) {
  return (
    item.validConsent &&
    item.fieldReady &&
    item.reviewed &&
    item.row.story_publication_status === "published" &&
    item.row.story_published_at &&
    !item.row.story_withdrawn_at
  );
}
// Load story candidates and return only records that still pass every public-release gate.
async function readPublicStories(db) {
  const ids = (
    await db.query(`SELECT DISTINCT s.story_id,s.story_published_at FROM srca_demo.story s JOIN srca_demo.audit_log a
    ON a.entity_id=s.story_id AND a.entity_type='project_story' AND a.action='project_story_submitted'
    WHERE s.story_publication_status='published' AND s.story_withdrawn_at IS NULL ORDER BY s.story_published_at DESC,s.story_id`)
  ).rows;
  const items = [];
  for (const row of ids) {
    const item = await inspectStory(db, row.story_id);
    if (item && publicReady(item)) items.push(publicStory(item));
  }
  return { items };
}
// Build and return an Express router using the injected database/access helpers for this project stories workflow.
function projectStories(express, pool, requireStaff, sameOrigin) {
  const router = express.Router();
  // Return stories only after current publication, consent, review and linked-field checks pass.
  router.get("/public/stories", async (_req, res) => {
    try {
      res.set("Cache-Control", "no-store").json(await readPublicStories(pool));
    } catch (error) {
      databaseError(res, error, "Stories are unavailable.");
    }
  });
  // Authenticate staff before any project-story library or edit action.
  router.use(
    "/staff/project-stories",
    requireStaff,
    (req, res, next) => {
      if (!role(req.localStaff))
        return sendError(res, 403, "Staff access is required.");
      if (
        req.method !== "GET" &&
        !["Admin", "Editor"].includes(role(req.localStaff))
      )
        return sendError(res, 403, "This account cannot submit stories.");
      if (req.method !== "GET" && !sameOrigin(req, req.headers.origin))
        return sendError(res, 403, "Request origin could not be verified.");
      next();
    },
    express.json({ limit: "16kb" }),
  );
  // Return role-appropriate story review data and existing project choices to staff.
  router.get("/staff/project-stories", async (req, res) => {
    try {
      const projects =
        role(req.localStaff) === "Viewer"
          ? []
          : (
              await pool.query(
                "SELECT project_id AS id,project_name AS name FROM srca_demo.project ORDER BY project_name",
              )
            ).rows;
      const ids = (
        await pool.query(
          "SELECT entity_id FROM srca_demo.audit_log WHERE entity_type='project_story' AND action='project_story_submitted' ORDER BY occurred_at DESC",
        )
      ).rows;
      const items = [];
      for (const { entity_id: id } of ids) {
        const item = await inspectStory(pool, id);
        if (!item) continue;
        const own = item.row.submitted_by === req.localStaff.staff_id;
        if (role(req.localStaff) === "Viewer") {
          if (publicReady(item))
            items.push({ ...publicStory(item), status: "published" });
          continue;
        }
        if (role(req.localStaff) !== "Admin" && !own && !publicReady(item))
          continue;
        items.push({
          ...publicStory(item),
          status: item.row.story_publication_status,
          fingerprint: item.fingerprint,
          validConsent: item.validConsent,
          reviewed: item.reviewed,
          fieldReady: item.fieldReady,
          fromField: item.fieldLinks.length > 0,
          ...(role(req.localStaff) === "Admin" || own
            ? {
                fieldEntryIds: item.fieldLinks.map((field) =>
                  String(field.field_entry_id),
                ),
                fieldReports: item.fieldReports,
              }
            : {}),
          own,
          ...(role(req.localStaff) === "Admin" || own
            ? {
                permissions: item.consents.map((consent) => ({
                  subjectRef: consent.subject_ref,
                  guardianRequired: consent.guardian_required,
                  guardianRef: consent.guardian_ref,
                  decision: consent.decision,
                  recordedAt: consent.recorded_at,
                  method: consent.method,
                })),
              }
            : {}),
          canPublish:
            role(req.localStaff) === "Admin" &&
            item.validConsent &&
            item.fieldReady,
        });
      }
      res
        .set("Cache-Control", "no-store")
        .json({ items, options: { projects } });
    } catch (error) {
      databaseError(res, error, "Stories could not be loaded.");
    }
  });
  // Validate the writer, consent and stable request identity before saving a new project story draft.
  router.post("/staff/project-stories", async (req, res) => {
    const body = req.body;
    if (
      typeof body?.requestId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        body.requestId,
      )
    )
      return sendError(res, 400, "Reload the form before submitting.");
    const errors = storyErrors(body);
    if (Object.keys(errors).length)
      return sendError(
        res,
        400,
        "Please complete the story and its sharing permission.",
        errors,
      );
    let db;
    try {
      db = await pool.connect();
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        body.requestId,
      ]);
      const existing = await inspectStory(db, body.requestId);
      if (existing) {
        const expected = createHash("sha256")
          .update(JSON.stringify({ projectId: body.projectId, body }))
          .digest("hex");
        let metadata;
        try {
          metadata = JSON.parse(existing.row.details);
        } catch {}
        if (
          existing.row.submitted_by !== req.localStaff.staff_id ||
          metadata?.requestHash !== expected
        )
          throw problem(
            409,
            "This submission ID belongs to a different story.",
          );
        await db.query("COMMIT");
        return res.status(200).json({ id: body.requestId });
      }
      await createStory(
        db,
        req.localStaff,
        body.requestId,
        body.projectId,
        body,
      );
      await db.query("COMMIT");
      res.status(201).json({ id: body.requestId });
    } catch (error) {
      if (db) await db.query("ROLLBACK").catch(() => {});
      if (error.statusCode)
        sendError(res, error.statusCode, error.message, error.fields);
      else databaseError(res, error, "Story could not be saved.");
    } finally {
      db?.release();
    }
  });
  // Authorize publication/withdrawal and compare the submitted fingerprint with current story/consent state.
  router.post(
    "/staff/project-stories/:id/:action(publish|withdraw)",
    recordId(),
    async (req, res) => {
      if (role(req.localStaff) !== "Admin")
        return sendError(
          res,
          403,
          "An Admin must review stories before publication.",
        );
      if (
        req.body?.confirmed !== true ||
        typeof req.body.fingerprint !== "string"
      )
        return sendError(
          res,
          400,
          "Confirm the story and sharing-permission review.",
        );
      let db;
      try {
        db = await pool.connect();
        await db.query("BEGIN");
        await db.query(
          "SELECT story_id FROM srca_demo.story WHERE story_id=$1 FOR UPDATE",
          [req.params.id],
        );
        const item = await inspectStory(db, req.params.id);
        if (!item) throw problem(404, "Story not found.");
        if (item.fingerprint !== req.body.fingerprint)
          throw problem(
            409,
            "The story or its permission changed. Reload before reviewing it.",
          );
        if (req.params.action === "publish") {
          if (!item.validConsent)
            throw problem(
              409,
              "Record current public-sharing and guardian permission before publishing.",
            );
          if (!item.fieldReady)
            throw problem(409, blockedFieldReportMessage(item.fieldReports));
          await db.query(
            `INSERT INTO srca_demo.local_media_review(media_kind,media_id,reviewed_by_staff_id,reviewed_at,consent_fingerprint)
          VALUES ('story',$1,$2,clock_timestamp(),$3) ON CONFLICT(media_kind,media_id) DO UPDATE SET reviewed_by_staff_id=EXCLUDED.reviewed_by_staff_id,reviewed_at=EXCLUDED.reviewed_at,consent_fingerprint=EXCLUDED.consent_fingerprint`,
            [req.params.id, req.localStaff.staff_id, item.fingerprint],
          );
          await db.query(
            "UPDATE srca_demo.story SET story_publication_status='published',story_published_at=clock_timestamp(),story_withdrawn_at=NULL WHERE story_id=$1",
            [req.params.id],
          );
        } else
          await db.query(
            "UPDATE srca_demo.story SET story_publication_status='withdrawn',story_withdrawn_at=clock_timestamp() WHERE story_id=$1",
            [req.params.id],
          );
        await audit(
          db,
          req.localStaff,
          "project_story_" + req.params.action,
          req.params.id,
        );
        await db.query("COMMIT");
        res.status(204).end();
      } catch (error) {
        if (db) await db.query("ROLLBACK").catch(() => {});
        if (error.statusCode) sendError(res, error.statusCode, error.message);
        else databaseError(res, error, "Story review could not be saved.");
      } finally {
        db?.release();
      }
    },
  );
  return router;
}
module.exports = projectStories;
module.exports.createFieldStory = createFieldStory;
module.exports.storyErrors = storyErrors;
module.exports.readPublicStories = readPublicStories;
