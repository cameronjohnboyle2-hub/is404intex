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

async function readPages(db) {
  const pages = structuredClone(catalog.pages);
  const ids = pages.flatMap((page) =>
    page.sections.map((section) => contentId(page.key, section.key)),
  );
  const saved = await db.query(
    `SELECT content_id,content_title,content_live_text,content_draft_saved_at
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
      section.revision = revision(row?.content_draft_saved_at);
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
        .json({ pages: await readPages(pool) });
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
        const pageId = `simple-site-${target.page.key}`;
        await db.query(
          `INSERT INTO srca_demo.page(page_id,page_key,page_name,url_slug)
        VALUES ($1,$1,$2,$3) ON CONFLICT(page_id) DO NOTHING`,
          [pageId, target.page.label, target.page.path],
        );
        const result = await db.query(
          `INSERT INTO srca_demo.content
        (content_id,page_id,section_key,content_type,content_title,content_live_text,content_draft_text,
         content_draft_saved_at,content_draft_saved_by_staff_id,content_published_at,content_published_by_staff_id,content_publication_state)
        VALUES ($1,$2,$3,'text',$4,$5,$5,clock_timestamp(),$6,clock_timestamp(),$6,'published')
        ON CONFLICT(content_id) DO UPDATE SET content_title=EXCLUDED.content_title,
          content_live_text=EXCLUDED.content_live_text,content_draft_text=EXCLUDED.content_draft_text,
          content_draft_saved_at=clock_timestamp(),content_draft_saved_by_staff_id=$6,
          content_published_at=clock_timestamp(),content_published_by_staff_id=$6,
          content_publication_state='published',content_withdrawn_at=NULL,content_withdrawn_by_staff_id=NULL
        RETURNING content_draft_saved_at`,
          [
            id,
            pageId,
            target.section.key,
            body.title.trim(),
            body.body.trim(),
            req.localStaff.staff_id,
          ],
        );
        await db.query(
          `INSERT INTO srca_demo.audit_log(audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at,details)
        VALUES ($1,$2,'website_section_saved','content',$3,now(),$4)`,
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
          ],
        );
        await db.query("COMMIT");
        res.json({
          saved: true,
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
