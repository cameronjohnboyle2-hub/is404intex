// Fixed page sections only: Admins edit words without changing page layout or links.
const { randomUUID } = require("node:crypto");
const { normalizeRole } = require("./local-permissions");
const { sendError, databaseError } = require("./api-errors");
const catalog = require("./public-page-sections.json");

function contentId(page, section) {
  return `simple-site-${page}-${section}`;
}
function revision(value) {
  return value ? new Date(value).toISOString() : null;
}
function definition(pageKey, sectionKey) {
  const page = catalog.pages.find((item) => item.key === pageKey);
  const section = page?.sections.find((item) => item.key === sectionKey);
  return section ? { page, section } : null;
}

// Fixed-section drafts use a versioned JSON envelope so a private heading never
// overwrites content_title (the live heading). Legacy plain text remains readable.
function parseDraft(row) {
  if (row?.content_draft_text == null) return null;
  try {
    const value = JSON.parse(row.content_draft_text);
    if (value?.format === "simple-site-draft-v1" &&
        typeof value.title === "string" && typeof value.body === "string")
      return { title: value.title, body: value.body };
  } catch (_) { /* Legacy drafts store only the paragraph. */ }
  return { title: row.content_title, body: row.content_draft_text };
}
async function readStaffPages(db) {
  const pages = await readPages(db);
  const ids = pages.flatMap(page => page.sections.map(section => contentId(page.key, section.key)));
  const saved = await db.query(`SELECT content_id,content_title,content_draft_text,content_draft_saved_at
    FROM srca_demo.content WHERE content_id=ANY($1::text[])`, [ids]);
  const byId = new Map(saved.rows.map(row => [row.content_id, row]));
  for (const page of pages) for (const section of page.sections) {
    const row = byId.get(contentId(page.key, section.key));
    section.draft = parseDraft(row);
    section.hasDraft = Boolean(section.draft &&
      (section.draft.title !== section.title || section.draft.body !== section.body));
    section.revision = revision(row?.content_draft_saved_at);
  }
  return pages;
}

async function readPages(db) {
  const pages = structuredClone(catalog.pages);
  const ids = pages.flatMap((page) =>
    page.sections.map((section) => contentId(page.key, section.key)),
  );
  const saved = await db.query(
    `SELECT content_id,content_title,content_live_text,content_published_at
    FROM srca_demo.content WHERE content_id=ANY($1::text[])
      AND content_publication_state='published' AND content_withdrawn_at IS NULL`,
    [ids],
  );
  const byId = new Map(saved.rows.map((row) => [row.content_id, row]));
  // Retain the current homepage wording while introducing the fixed section editor.
  const legacy =
    await db.query(`SELECT c.section_key,c.content_title,c.content_live_text
    FROM srca_demo.content c JOIN srca_demo.page p USING(page_id)
    WHERE p.page_key='local-home' AND c.content_type='text'
      AND c.content_publication_state='published' AND c.content_withdrawn_at IS NULL
      AND c.content_published_at IS NOT NULL ORDER BY c.display_order NULLS LAST,c.content_id`);
  const legacyBySlot = new Map(
    legacy.rows.map((row) => [row.section_key, row]),
  );
  for (const page of pages) {
    for (const section of page.sections) {
      const old = legacyBySlot.get(section.legacySlot);
      if (old?.content_live_text != null) {
        section[section.legacyField || "body"] = old.content_live_text;
        if (section.legacySlot === "home-update" && old.content_title)
          section.title = old.content_title;
      }
      const row = byId.get(contentId(page.key, section.key));
      if (row) {
        section.title = row.content_title;
        section.body = row.content_live_text;
      }
      section.revision = revision(row?.content_published_at);
    }
  }
  return pages;
}

module.exports = function simpleSiteContent(
  express,
  pool,
  requireStaff,
  sameOrigin,
) {
  const router = express.Router();
  router.get("/public/site-content", async (_req, res) => {
    try {
      const pages = await readPages(pool);
      const heroPhoto =
        await require("./homepage-photo").readHomepagePhoto(pool);
      res.set("Cache-Control", "no-store").json({ pages, heroPhoto });
    } catch (error) {
      databaseError(res, error, "Website text is temporarily unavailable.");
    }
  });
  router.get("/staff/site-content", requireStaff, async (req, res) => {
    if (normalizeRole(req.localStaff.staff_role) !== "Admin")
      return sendError(res, 403, "Only an Admin can edit website pages.");
    try {
      res
        .set("Cache-Control", "no-store")
        .json({ pages: await readStaffPages(pool) });
    } catch (error) {
      databaseError(res, error, "Website text is temporarily unavailable.");
    }
  });
  router.patch(
    "/staff/site-content/:page/:section",
    requireStaff,
    express.json({ limit: "48kb" }),
    async (req, res) => {
      if (normalizeRole(req.localStaff.staff_role) !== "Admin")
        return sendError(res, 403, "Only an Admin can edit website pages.");
      if (!sameOrigin(req, req.get("origin")))
        return sendError(res, 403, "Request origin could not be verified.");
      const target = definition(req.params.page, req.params.section);
      if (!target)
        return sendError(res, 404, "Choose an existing page and section.");
      const body = req.body;
      const fields = {};
      const action = body?.action ?? "publish";
      if (!["save_draft", "publish"].includes(action))
        fields.action = "Choose Save draft or Publish to website.";
      if (
        typeof body?.title !== "string" ||
        !body.title.trim() ||
        body.title.length > 500
      )
        fields.title = "Enter a heading of 1–500 characters.";
      if (typeof body?.body !== "string" || body.body.length > 10000)
        fields.body = "Keep the paragraph text under 10,000 characters.";
      if (
        !body ||
        !Object.hasOwn(body, "expectedRevision") ||
        !(
          body.expectedRevision === null ||
          (typeof body.expectedRevision === "string" &&
            Number.isFinite(Date.parse(body.expectedRevision)))
        )
      )
        fields.record = "Reload the section before saving.";
      // Images belong to the one homepage photo slot, never an arbitrary text section.
      if (body?.photoId || body?.image || body?.imageUrl)
        fields.image =
          "Use the homepage photo control to change the lead photograph.";
      if (Object.keys(fields).length)
        return sendError(res, 400, "Check the highlighted fields.", fields);
      let db;
      try {
        db = await pool.connect();
        await db.query("BEGIN");
        const id = contentId(target.page.key, target.section.key);
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          id,
        ]);
        const current = (
          await db.query(
            "SELECT * FROM srca_demo.content WHERE content_id=$1 FOR UPDATE",
            [id],
          )
        ).rows[0];
        if (
          revision(current?.content_draft_saved_at) !== body.expectedRevision
        ) {
          await db.query("ROLLBACK");
          return sendError(
            res,
            409,
            "This section changed. Reload it before saving; your text is still here.",
          );
        }
        // Existing installations may already own this public URL under a legacy
        // page ID/key. Reuse that row without renaming it. Untargeted conflict
        // handling also lets simultaneous first saves of different sections wait
        // for and reuse the same newly created page.
        const proposedPageId = `simple-site-${target.page.key}`;
        await db.query(
          `INSERT INTO srca_demo.page(page_id,page_key,page_name,url_slug)
        VALUES ($1,$1,$2,$3) ON CONFLICT DO NOTHING`,
          [proposedPageId, target.page.label, target.page.path],
        );
        const pageRow = (await db.query(
          "SELECT page_id FROM srca_demo.page WHERE url_slug=$1 FOR KEY SHARE",
          [target.page.path],
        )).rows[0];
        if (!pageRow) throw new Error("Website page URL is not available.");
        const pageId = pageRow.page_id;
        const draftText = JSON.stringify({ format: "simple-site-draft-v1",
          title: body.title.trim(), body: body.body.trim() });
        const publish = action === "publish";
        const result = await db.query(
          `INSERT INTO srca_demo.content
        (content_id,page_id,section_key,content_type,content_title,content_live_text,content_draft_text,
         content_draft_saved_at,content_draft_saved_by_staff_id,content_published_at,content_published_by_staff_id,content_publication_state)
        VALUES ($1,$2,$3,'text',$4,$5,$7,clock_timestamp(),$6,
          CASE WHEN $8 THEN clock_timestamp() END,CASE WHEN $8 THEN $6 END,
          CASE WHEN $8 THEN 'published' ELSE 'draft' END)
        ON CONFLICT(content_id) DO UPDATE SET
          page_id=EXCLUDED.page_id,
          content_title=CASE WHEN $8 THEN EXCLUDED.content_title ELSE content.content_title END,
          content_live_text=CASE WHEN $8 THEN EXCLUDED.content_live_text ELSE content.content_live_text END,
          content_draft_text=EXCLUDED.content_draft_text,
          content_draft_saved_at=clock_timestamp(),content_draft_saved_by_staff_id=$6,
          content_published_at=CASE WHEN $8 THEN clock_timestamp() ELSE content.content_published_at END,
          content_published_by_staff_id=CASE WHEN $8 THEN $6 ELSE content.content_published_by_staff_id END,
          content_publication_state=CASE WHEN $8 THEN 'published' ELSE content.content_publication_state END,
          content_withdrawn_at=CASE WHEN $8 THEN NULL ELSE content.content_withdrawn_at END,
          content_withdrawn_by_staff_id=CASE WHEN $8 THEN NULL ELSE content.content_withdrawn_by_staff_id END
        RETURNING content_draft_saved_at`,
          [id, pageId, target.section.key,
            publish ? body.title.trim() : target.section.title,
            publish ? body.body.trim() : null,
            req.localStaff.staff_id, draftText, publish],
        );
        await db.query(
          `INSERT INTO srca_demo.audit_log(audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at,details)
        VALUES ($1,$2,$5,'content',$3,now(),$4)`,
          [
            randomUUID(),
            req.localStaff.staff_id,
            id,
            JSON.stringify({
              page: target.page.key,
              section: target.section.key,
              previous: current
                ? {
                    title: current.content_title,
                    body: current.content_live_text,
                  }
                : null,
            }),
            publish ? "website_section_saved" : "website_section_draft_saved",
          ],
        );
        await db.query("COMMIT");
        res.json({
          saved: true,
          published: publish,
          revision: revision(result.rows[0].content_draft_saved_at),
        });
      } catch (error) {
        if (db) await db.query("ROLLBACK").catch(() => {});
        databaseError(res, error, "The website change could not be saved.");
      } finally {
        if (db) db.release();
      }
    },
  );
  return router;
};
module.exports.readPages = readPages;
