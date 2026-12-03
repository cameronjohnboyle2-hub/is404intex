// The guarded staff content API uses Express and PostgreSQL to keep drafts separate from published text and record changes atomically.
const { sendError, databaseError, recordId } = require('./api-errors');
// Editorial text stays private until publication. Media has a separate consent workflow.
const { randomUUID } = require('node:crypto');
const { normalizeRole } = require('./local-permissions');

const slotKeys = ['mission', 'vision', 'education', 'basic-needs', 'livelihoods'];
const eligibleContent = `
  c.content_type = 'text' AND p.page_key = 'local-home'
  AND (c.content_story_id IS NULL OR c.content_story_id = 'LOCAL-STORY-001')
  AND (c.content_photo_id IS NULL OR c.content_photo_id = 'LOCAL-PHOTO-001')
  AND c.content_business_id IS NULL AND c.content_project_id IS NULL
`;

// Convert a database timestamp into the API timestamp representation.
function timestamp(value) {
  const milliseconds = value == null ? NaN : new Date(value).getTime();
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

// Map stored content and publication metadata into the staff editor response.
function staffItem(row) {
  return {
    id: row.content_id,
    type: 'Page',
    editor: 'local-text',
    title: row.content_title,
    status: row.content_publication_state || 'draft',
    body: row.content_draft_text ?? row.content_live_text ?? '',
    liveBody: row.content_live_text,
    publishedAt: row.content_published_at,
    updatedAt: row.content_draft_saved_at || row.content_published_at || new Date(0).toISOString(),
    draftSavedAt: row.content_draft_saved_at,
  };
}

// A middleware may finish a denied response instead of calling next().
// Adapt existing access middleware to an awaited decision before the content operation proceeds.
function authorize(middleware, req, res) {
  return new Promise((resolve, reject) => {
    // Resolve authorization as denied if middleware has already finished the HTTP response.
    const finished = () => resolve(false);
    res.once('finish', finished);
    // Resolve middleware authorization or propagate its error to the awaiting route.
    const next = error => {
      res.removeListener('finish', finished);
      if (error) reject(error);
      else resolve(true);
    };
    try {
      Promise.resolve(middleware(req, res, next)).catch(next);
    } catch (error) { next(error); }
  });
}

// Build and return an Express router using the injected database/access helpers for this local content workflow.
module.exports = function localContentRouter(express, pool, requireStaff, isSameOrigin, access = {}) {
  const router = express.Router();
  const permissions = {
    read: access.read || requireStaff,
    edit: access.edit || requireStaff,
    publish: access.publish || requireStaff,
  };

  // Return only live, unwithdrawn homepage text in the supported slots and additional text sections.
  router.get('/public/home-content', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT c.content_id, c.content_title, c.content_live_text, c.section_key
        FROM srca_demo.content c JOIN srca_demo.page p ON p.page_id = c.page_id
        WHERE ${eligibleContent}
          AND c.content_publication_state = 'published'
          AND c.content_published_at IS NOT NULL AND c.content_withdrawn_at IS NULL
          AND c.content_live_text IS NOT NULL
        ORDER BY c.display_order NULLS LAST, c.content_id
      `);
      const slots = {};
      const sections = [];
      for (const row of rows) {
        if (slotKeys.includes(row.section_key)) slots[row.section_key] = row.content_live_text;
        else sections.push({ id: row.content_id, title: row.content_title, body: row.content_live_text });
      }
      res.set('Cache-Control', 'no-store').json({ slots, sections });
    } catch {
      sendError(res, 503, 'Content unavailable.');
    }
  });

  // Return eligible text drafts and live-state metadata to staff with content-read permission.
  router.get('/staff/content', permissions.read, async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT c.* FROM srca_demo.content c JOIN srca_demo.page p ON p.page_id = c.page_id
        WHERE ${eligibleContent} ORDER BY c.display_order NULLS LAST, c.content_id
      `);
      res.set('Cache-Control', 'no-store').json({ items: rows.map(staffItem) });
    } catch {
      sendError(res, 503, 'Content unavailable.');
    }
  });

  // Insert the staff content action into the audit log using the caller's transaction.
  async function writeAudit(client, staffId, action, entityType, id, details = null) {
    await client.query(`
      INSERT INTO srca_demo.audit_log
        (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at, details)
      VALUES ($1, $2, $3, $4, $5, now(), $6)
    `, [randomUUID(), staffId, action, entityType, id, details]);
  }

  // Save draft text and editor metadata separately from live published content.
  async function saveDraft(client, id, body, staffId) {
    await client.query(`
      UPDATE srca_demo.content
      SET content_draft_text = $2, content_draft_saved_at = clock_timestamp(),
          content_draft_saved_by_staff_id = $3
      WHERE content_id = $1
    `, [id, body.trim(), staffId]);
  }

  // Remove the content from public view and withdraw linked media within the caller's transaction.
  async function withdraw(client, row, staffId) {
    await client.query(`
      UPDATE srca_demo.content
      SET content_publication_state = 'withdrawn', content_withdrawn_at = now(),
          content_withdrawn_by_staff_id = $2
      WHERE content_id = $1
    `, [row.content_id, staffId]);
    // The table names come only from this fixed list, never from a request.
    for (const [kind, id] of [['story', row.content_story_id], ['photo', row.content_photo_id]]) {
      if (!id) continue;
      await client.query(`
        UPDATE srca_demo.${kind}
        SET ${kind}_publication_status = 'withdrawn', ${kind}_withdrawn_at = now()
        WHERE ${kind}_id = $1
      `, [id]);
      await writeAudit(client, staffId, 'media_withdraw', kind, id, `Withdrawn with content ${row.content_id}`);
    }
  }

  // Validate the content action/revision and required capability, then save, publish or withdraw transactionally.
  router.patch('/staff/content/:id', requireStaff, recordId(), express.json({ limit: '16kb' }), async (req, res) => {
    if (normalizeRole(req.localStaff.staff_role) !== 'Admin') return sendError(res, 403, 'Only an Admin can edit public page text.');
    if (!isSameOrigin(req, req.headers.origin)) {
      return sendError(res, 403, 'Request origin could not be verified.');
    }
    const input = req.body;
    if (!input || Array.isArray(input) || typeof input !== 'object') {
      return sendError(res, 400, 'Invalid content update.');
    }
    if (input.action !== undefined && !['save', 'publish', 'withdraw'].includes(input.action)) {
      return sendError(res, 400, 'Invalid content action.');
    }
    const fullRecord = input.id !== undefined;
    if (fullRecord && (input.id !== req.params.id || !['draft', 'published', 'withdrawn'].includes(input.status))) {
      return sendError(res, 400, 'Content identity or status is invalid.');
    }
    if (!input.action && !fullRecord) return sendError(res, 400, 'A content record or action is required.');
    if (input.expectedDraftSavedAt !== undefined && timestamp(input.expectedDraftSavedAt) === null) {
      return sendError(res, 400, 'A valid saved draft timestamp is required.');
    }
    if (input.draftSavedAt != null && timestamp(input.draftSavedAt) === null) {
      return sendError(res, 400, 'Saved draft timestamp is invalid.');
    }
    if (input.publishedAt != null && timestamp(input.publishedAt) === null) {
      return sendError(res, 400, 'Publication timestamp is invalid.');
    }
    let client;
    try {
      client = await pool.connect();
      // Keep related data, consent and audit changes in one transaction so a failed step cannot leave a partially completed action.
      await client.query('BEGIN');
      const current = await client.query(`
        SELECT c.* FROM srca_demo.content c JOIN srca_demo.page p ON p.page_id = c.page_id
        WHERE c.content_id = $1 AND ${eligibleContent} FOR UPDATE OF c
      `, [req.params.id]);
      // Roll back the current content operation and return the specified HTTP failure.
      const fail = async (status, error) => {
        await client.query('ROLLBACK');
        sendError(res, status, error);
      };
      if (!current.rowCount) return await fail(404, 'Content not found.');
      const row = current.rows[0];
      // The existing schema has one title, not separate draft/live titles.
      // Reject changes rather than exposing a draft title on the public site.
      if ((input.title !== undefined && input.title !== row.content_title) || (input.type !== undefined && input.type !== 'Page')) {
        return await fail(400, 'Only page body text can be edited with the existing database schema.');
      }
      let action = input.action;
      if (!action) {
        if (input.status === 'withdrawn') action = 'withdraw';
        else if (input.status === 'published' && input.publishedAt != null && timestamp(input.publishedAt) !== timestamp(row.content_published_at)) action = 'publish';
        else action = 'save';
      }
      const permitted = await authorize(action === 'save' ? permissions.edit : permissions.publish, req, res);
      if (!permitted) { await client.query('ROLLBACK'); return; }
      const needsBody = action === 'save' || (action === 'publish' && fullRecord);
      if (needsBody && (typeof input.body !== 'string' || !input.body.trim() || input.body.length > 5000)) {
        return await fail(400, 'Content body must contain between 1 and 5000 characters.');
      }
      const expected = input.expectedDraftSavedAt ?? input.draftSavedAt;
      if (expected !== undefined && timestamp(expected) !== timestamp(row.content_draft_saved_at)) {
        return await fail(409, 'The draft changed. Reload the content before saving or publishing.');
      }
      if (action === 'publish' && !fullRecord && (!row.content_draft_text?.trim() || timestamp(expected) === null)) {
        return await fail(409, 'Save the current draft before publishing, and reload if someone else changed it.');
      }
      if (action === 'save' || (action === 'publish' && fullRecord)) {
        await saveDraft(client, row.content_id, input.body, req.localStaff.staff_id);
      }
      if (action === 'publish') {
        await client.query(`
          UPDATE srca_demo.content
          SET content_live_text = content_draft_text, content_publication_state = 'published',
              content_published_at = clock_timestamp(), content_published_by_staff_id = $2,
              content_withdrawn_at = NULL, content_withdrawn_by_staff_id = NULL
          WHERE content_id = $1
        `, [row.content_id, req.localStaff.staff_id]);
      }
      if (action === 'withdraw') await withdraw(client, row, req.localStaff.staff_id);
      await writeAudit(client, req.localStaff.staff_id, `content_${action}`, 'content', row.content_id);
      await client.query('COMMIT');
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local content update failed:', error.code || 'DATABASE_ERROR');
      if (!res.headersSent) databaseError(res, error, 'Content update failed. Please try again.');
    } finally {
      client?.release();
    }
  });
  return router;
};
