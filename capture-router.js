// IS 403: Express API router for configurable adaptive field capture, mounted only behind authenticated staff capability gates.
// Keeps private answers/notes isolated from public feeds, legacy local_field_test_detail,
// logs, and audit details strings.
const { randomUUID } = require('node:crypto');
const { sendError, databaseError } = require('./api-errors');
const validation = require('./capture-validation');
const { attachVoiceRoutes } = require('./capture-voice');

function uuidParam(paramName = 'id') {
  return function checkUuidParam(req, res, next) {
    if (!validation.isUuid(req.params[paramName])) {
      return sendError(res, 400, 'The record ID is invalid. Open the record again from its list.');
    }
    req.params[paramName] = req.params[paramName].trim().toLowerCase();
    next();
  };
}

function formatCatalogItem(row) {
  return {
    templateId: row.template_id,
    slug: row.slug,
    versionId: row.version_id,
    versionNo: row.version_no,
    title: row.title,
    fields: row.fields || [],
    publishedAt: row.published_at,
  };
}

function formatVersionItem(row) {
  return {
    id: row.id,
    templateId: row.template_id,
    versionNo: row.version_no,
    state: row.state,
    revision: row.revision,
    title: row.title,
    fields: row.fields || [],
    createdBy: row.created_by,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    publishedBy: row.published_by,
  };
}

function formatNumberResult(raw) {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!str.includes('.')) return str;
  return str.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

// IS 403: Keep capture schema/ACL failures distinct and sanitized for the private offline client.
function captureDatabaseError(res, error, fallback) {
  if (['42P01', '42703', '42501'].includes(error?.code)) {
    return res.status(503).set('Cache-Control', 'no-store').json({
      error: 'The capture database is unavailable or needs setup.',
      code: 'CAPTURE_UNAVAILABLE',
    });
  }
  return databaseError(res, error || {}, fallback);
}

async function writeAudit(client, actorStaffId, action, entityType, entityId, details = null) {
  // Never store note text, answers, transcripts, or audio in audit details.
  await client.query(`
    INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at, details)
    VALUES ($1, $2, $3, $4, $5, now(), $6)
  `, [randomUUID(), actorStaffId, action, entityType, String(entityId), details]);
}

function cloneFieldsWithFreshIds(fields) {
  return (Array.isArray(fields) ? fields : []).map((f) => {
    const copy = {
      id: randomUUID(),
      label: f.label,
      helpText: f.helpText || '',
      type: f.type,
      required: Boolean(f.required),
    };
    if (f.type === 'number') {
      if (f.unit) copy.unit = f.unit;
      copy.integerOnly = Boolean(f.integerOnly);
    } else if (f.type === 'choice') {
      copy.options = (f.options || []).map(o => ({ id: randomUUID(), label: o.label }));
    }
    return copy;
  });
}

async function generateUniqueSlug(client, title) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'capture-form';
  const safeBase = base.length < 2 ? `${base}-form` : base;
  const existing = await client.query('SELECT slug FROM srca_demo.capture_template WHERE slug = $1', [safeBase]);
  if (!existing.rowCount) return safeBase;
  const suffix = randomUUID().slice(0, 6);
  return `${safeBase.slice(0, 72)}-${suffix}`;
}

module.exports = function createCaptureRouter(express, pool, access, isSameOrigin) {
  const router = express.Router();
  const requireUse = access.use;
  const requireManage = access.manage;
  const requireReview = access.review;
  const requireReport = access.report;
  const jsonParser = express.json({ limit: '32kb' });

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.use((req, res, next) => {
    if (req.method !== 'GET' && !isSameOrigin(req, req.headers.origin)) {
      return sendError(res, 403, 'Request origin could not be verified.');
    }
    next();
  });

  // IS 403: Mount route-scoped voice parsers only after origin validation and before catalog/business routes.
  attachVoiceRoutes(router, express, pool, requireUse, isSameOrigin);

  // ── Field Catalog ─────────────────────────────────────────────────────────────
  router.get('/catalog', requireUse, async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT DISTINCT ON (ct.id)
          ct.id AS template_id, ct.slug, v.id AS version_id,
          v.version_no, v.title, v.fields, v.published_at
        FROM srca_demo.capture_template ct
        JOIN srca_demo.capture_template_version v
          ON v.template_id = ct.id AND v.state = 'published'
        WHERE ct.archived_at IS NULL
        ORDER BY ct.id, v.version_no DESC
      `);
      const items = result.rows
        .map(formatCatalogItem)
        .sort((a, b) => a.title.localeCompare(b.title));
      res.json({ items });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not load form catalog.');
    }
  });

  // ── Admin Form Templates ──────────────────────────────────────────────────────
  router.get('/templates', requireManage, async (_req, res) => {
    try {
      const templatesRes = await pool.query(`
        SELECT id, slug, archived_at, created_by, created_at
        FROM srca_demo.capture_template
        ORDER BY (archived_at IS NOT NULL) ASC, created_at ASC, slug ASC
      `);
      const versionsRes = await pool.query(`
        SELECT id, template_id, version_no, state, revision, title, fields,
               created_by, created_at, published_at, published_by
        FROM srca_demo.capture_template_version
        ORDER BY version_no DESC
      `);
      const versionsByTpl = new Map();
      for (const v of versionsRes.rows) {
        if (!versionsByTpl.has(v.template_id)) versionsByTpl.set(v.template_id, []);
        versionsByTpl.get(v.template_id).push(v);
      }
      const items = templatesRes.rows.map((t) => {
        const versions = versionsByTpl.get(t.id) || [];
        const draft = versions.find(v => v.state === 'draft') || null;
        const published = versions.find(v => v.state === 'published') || null;
        const latest = draft || published;
        let status = 'draft';
        if (t.archived_at) status = 'archived';
        else if (published && draft) status = 'published_with_draft';
        else if (published) status = 'published';
        return {
          id: t.id,
          slug: t.slug,
          title: latest?.title || t.slug,
          status,
          archivedAt: t.archived_at,
          createdBy: t.created_by,
          createdAt: t.created_at,
          publishedVersion: published ? formatVersionItem(published) : null,
          draftVersion: draft ? formatVersionItem(draft) : null,
          versions: versions.map(v => ({
            id: v.id,
            versionNo: v.version_no,
            state: v.state,
            revision: v.revision,
            title: v.title,
            publishedAt: v.published_at,
            createdAt: v.created_at,
          })),
        };
      });
      res.json({ items });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not load form templates.');
    }
  });

  router.get('/templates/:id', requireManage, uuidParam('id'), async (req, res) => {
    try {
      const tplRes = await pool.query(
        'SELECT id, slug, archived_at, created_by, created_at FROM srca_demo.capture_template WHERE id = $1',
        [req.params.id],
      );
      if (!tplRes.rowCount) return sendError(res, 404, 'Form template not found.');
      const t = tplRes.rows[0];

      const versionsRes = await pool.query(`
        SELECT id, template_id, version_no, state, revision, title, fields,
               created_by, created_at, published_at, published_by
        FROM srca_demo.capture_template_version
        WHERE template_id = $1
        ORDER BY version_no DESC
      `, [t.id]);

      const versions = versionsRes.rows.map(formatVersionItem);
      const draftVersion = versions.find(v => v.state === 'draft') || null;
      const latestPublishedVersion = versions.find(v => v.state === 'published') || null;

      let selectedVersion = draftVersion || latestPublishedVersion || null;
      if (req.query.versionId !== undefined) {
        if (!validation.isUuid(req.query.versionId)) {
          return sendError(res, 400, 'Invalid versionId query parameter.');
        }
        const match = versions.find(v => v.id === req.query.versionId.trim().toLowerCase());
        if (!match) return sendError(res, 404, 'Requested form version was not found.');
        selectedVersion = match;
      }

      res.json({
        item: {
          id: t.id,
          slug: t.slug,
          archivedAt: t.archived_at,
          createdBy: t.created_by,
          createdAt: t.created_at,
          draftVersion,
          latestPublishedVersion,
          selectedVersion,
          versions: versions.map(v => ({
            id: v.id,
            versionNo: v.versionNo,
            state: v.state,
            revision: v.revision,
            title: v.title,
            publishedAt: v.publishedAt,
            createdAt: v.createdAt,
          })),
        },
      });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not load form template details.');
    }
  });

  router.post('/templates', requireManage, jsonParser, async (req, res) => {
    const body = req.body;
    if (!validation.isPlainObject(body)) return sendError(res, 400, 'Template payload must be a JSON object.');
    for (const k of Object.keys(body)) {
      if (!['title', 'slug', 'duplicateFromTemplateId', 'fields'].includes(k)) {
        return sendError(res, 400, `Unexpected property "${k}".`);
      }
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > validation.MAX_TITLE_LEN) {
      return sendError(res, 400, 'Enter a form title (1-120 characters).', { title: 'Enter 1-120 characters.' });
    }
    if (body.slug !== undefined && (typeof body.slug !== 'string' || !validation.SLUG_RE.test(body.slug.trim()))) {
      return sendError(res, 400, 'Slug must use lowercase letters, numbers, and hyphens.', { slug: 'Invalid slug format.' });
    }
    if (body.duplicateFromTemplateId !== undefined && !validation.isUuid(body.duplicateFromTemplateId)) {
      return sendError(res, 400, 'Invalid source template ID.', { duplicateFromTemplateId: 'Invalid UUID.' });
    }

    let normalizedFields = [];
    if (body.fields !== undefined) {
      const check = validation.validateFieldDefinitions(body.fields);
      if (check.error) return sendError(res, 400, check.error, check.fields);
      normalizedFields = check.normalized;
    }

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      if (body.duplicateFromTemplateId) {
        const srcVer = await client.query(`
          SELECT fields FROM srca_demo.capture_template_version
          WHERE template_id = $1
          ORDER BY (state = 'published') DESC, version_no DESC
          LIMIT 1
        `, [body.duplicateFromTemplateId.trim().toLowerCase()]);
        if (!srcVer.rowCount) {
          await client.query('ROLLBACK');
          return sendError(res, 404, 'Source template to duplicate was not found.');
        }
        normalizedFields = cloneFieldsWithFreshIds(srcVer.rows[0].fields);
      }

      const slug = body.slug ? body.slug.trim() : await generateUniqueSlug(client, title);
      const templateId = randomUUID();
      const versionId = randomUUID();
      const actorId = req.localStaff.staff_id;

      await client.query(`
        INSERT INTO srca_demo.capture_template (id, slug, created_by)
        VALUES ($1, $2, $3)
      `, [templateId, slug, actorId]);

      const verRes = await client.query(`
        INSERT INTO srca_demo.capture_template_version
          (id, template_id, version_no, state, revision, title, fields, created_by)
        VALUES ($1, $2, 1, 'draft', 1, $3, $4::jsonb, $5)
        RETURNING *
      `, [versionId, templateId, title, JSON.stringify(normalizedFields), actorId]);

      await writeAudit(client, actorId, 'capture_template_created', 'capture_template', templateId, slug);
      await client.query('COMMIT');

      res.status(201).json({
        item: {
          id: templateId,
          slug,
          archivedAt: null,
          draftVersion: formatVersionItem(verRes.rows[0]),
          latestPublishedVersion: null,
        },
      });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not create form template.');
    } finally {
      if (client) client.release();
    }
  });

  router.put('/templates/:id/draft', requireManage, uuidParam('id'), jsonParser, async (req, res) => {
    const body = req.body;
    if (!validation.isPlainObject(body)) return sendError(res, 400, 'Draft payload must be a JSON object.');
    for (const k of Object.keys(body)) {
      if (!['title', 'fields', 'expectedRevision', 'basePublishedVersionId'].includes(k)) {
        return sendError(res, 400, `Unexpected property "${k}".`);
      }
    }
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title || title.length > validation.MAX_TITLE_LEN) {
      return sendError(res, 400, 'Enter a form title (1-120 characters).', { title: 'Enter 1-120 characters.' });
    }
    if (!Number.isInteger(body.expectedRevision) || body.expectedRevision < 0) {
      return sendError(res, 400, 'Expected revision integer is required.', { expectedRevision: 'Required integer.' });
    }
    if (body.basePublishedVersionId !== undefined && body.basePublishedVersionId !== null && !validation.isUuid(body.basePublishedVersionId)) {
      return sendError(res, 400, 'Invalid basePublishedVersionId.');
    }
    const fieldsCheck = validation.validateFieldDefinitions(body.fields);
    if (fieldsCheck.error) return sendError(res, 400, fieldsCheck.error, fieldsCheck.fields);

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      const tplRes = await client.query('SELECT id, slug, archived_at FROM srca_demo.capture_template WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!tplRes.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Form template not found.');
      }
      if (tplRes.rows[0].archived_at) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'Archived templates cannot be edited. Duplicate it to start a new form.');
      }

      const versionsRes = await client.query(`
        SELECT * FROM srca_demo.capture_template_version
        WHERE template_id = $1
        ORDER BY version_no DESC
      `, [req.params.id]);

      const currentDraft = versionsRes.rows.find(v => v.state === 'draft');
      const latestPublished = versionsRes.rows.find(v => v.state === 'published');
      let savedRow;

      if (currentDraft) {
        if (body.expectedRevision !== currentDraft.revision) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: 'Another admin updated this draft. Reload the latest draft before reapplying your edits.',
            code: 'CONFLICT',
            currentRevision: currentDraft.revision,
            currentDraft: formatVersionItem(currentDraft),
          });
        }
        const upd = await client.query(`
          UPDATE srca_demo.capture_template_version
          SET title = $2, fields = $3::jsonb, revision = revision + 1
          WHERE id = $1 AND state = 'draft' AND revision = $4
          RETURNING *
        `, [currentDraft.id, title, JSON.stringify(fieldsCheck.normalized), body.expectedRevision]);
        if (!upd.rowCount) {
          await client.query('ROLLBACK');
          return sendError(res, 409, 'Draft changed concurrently. Reload and reapply your changes.');
        }
        savedRow = upd.rows[0];
      } else {
        if (!latestPublished) {
          await client.query('ROLLBACK');
          return sendError(res, 409, 'Template has no existing version.');
        }
        if (body.basePublishedVersionId && body.basePublishedVersionId.trim().toLowerCase() !== latestPublished.id) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: 'A newer version was published. Refresh before editing.',
            code: 'CONFLICT',
            currentRevision: latestPublished.revision,
            latestPublished: formatVersionItem(latestPublished),
          });
        }
        const nextVersionNo = Number(versionsRes.rows[0].version_no) + 1;
        const ins = await client.query(`
          INSERT INTO srca_demo.capture_template_version
            (id, template_id, version_no, state, revision, title, fields, created_by)
          VALUES ($1, $2, $3, 'draft', 1, $4, $5::jsonb, $6)
          RETURNING *
        `, [randomUUID(), req.params.id, nextVersionNo, title, JSON.stringify(fieldsCheck.normalized), req.localStaff.staff_id]);
        savedRow = ins.rows[0];
      }

      await client.query('COMMIT');
      res.json({ item: formatVersionItem(savedRow) });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not save template draft.');
    } finally {
      if (client) client.release();
    }
  });

  router.post('/templates/:id/publish', requireManage, uuidParam('id'), jsonParser, async (req, res) => {
    const body = req.body;
    if (!validation.isPlainObject(body)) return sendError(res, 400, 'Publish payload must be a JSON object.');
    for (const k of Object.keys(body)) {
      if (!['draftVersionId', 'expectedRevision'].includes(k)) {
        return sendError(res, 400, `Unexpected property "${k}".`);
      }
    }
    if (!validation.isUuid(body.draftVersionId) || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1) {
      return sendError(res, 400, 'Valid draftVersionId and expectedRevision are required.');
    }

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      const tplRes = await client.query('SELECT id, slug, archived_at FROM srca_demo.capture_template WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!tplRes.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Form template not found.');
      }
      if (tplRes.rows[0].archived_at) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'Archived templates cannot be published.');
      }

      const versionsRes = await client.query(`
        SELECT * FROM srca_demo.capture_template_version
        WHERE template_id = $1
        ORDER BY version_no DESC
      `, [req.params.id]);

      const draft = versionsRes.rows.find(v => v.state === 'draft');
      if (!draft) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'No draft version is ready to publish.');
      }
      if (draft.id !== body.draftVersionId.trim().toLowerCase() || draft.revision !== body.expectedRevision) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'Draft changed before publishing. Review the latest draft and try again.',
          code: 'CONFLICT',
          currentRevision: draft.revision,
          currentDraft: formatVersionItem(draft),
        });
      }

      const fieldsCheck = validation.validateFieldDefinitions(draft.fields);
      if (fieldsCheck.error) {
        await client.query('ROLLBACK');
        return sendError(res, 400, fieldsCheck.error, fieldsCheck.fields);
      }
      if (fieldsCheck.normalized.length === 0) {
        await client.query('ROLLBACK');
        return sendError(res, 400, 'Add at least one field before publishing this form.');
      }

      const prevPublished = versionsRes.rows.find(v => v.state === 'published');
      const actorId = req.localStaff.staff_id;

      const pubRes = await client.query(`
        UPDATE srca_demo.capture_template_version
        SET state = 'published', published_at = now(), published_by = $2,
            fields = $3::jsonb, revision = revision + 1
        WHERE id = $1 AND state = 'draft' AND revision = $4
        RETURNING *
      `, [draft.id, actorId, JSON.stringify(fieldsCheck.normalized), body.expectedRevision]);

      if (!pubRes.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'Draft changed before publish could complete.');
      }

      const published = pubRes.rows[0];
      const diff = validation.summarizePublishDiff(prevPublished?.fields || [], published.fields || []);
      await writeAudit(client, actorId, 'capture_template_published', 'capture_template_version', published.id, tplRes.rows[0].slug);
      await client.query('COMMIT');

      res.json({
        item: {
          templateId: tplRes.rows[0].id,
          slug: tplRes.rows[0].slug,
          versionId: published.id,
          versionNo: published.version_no,
          title: published.title,
          fields: published.fields || [],
          publishedAt: published.published_at,
        },
        diff,
      });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not publish template.');
    } finally {
      if (client) client.release();
    }
  });

  router.post('/templates/:id/archive', requireManage, uuidParam('id'), async (req, res) => {
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const cur = await client.query('SELECT * FROM srca_demo.capture_template WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!cur.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Form template not found.');
      }
      let row = cur.rows[0];
      if (!row.archived_at) {
        const upd = await client.query(
          'UPDATE srca_demo.capture_template SET archived_at = now() WHERE id = $1 RETURNING *',
          [req.params.id],
        );
        row = upd.rows[0];
        await writeAudit(client, req.localStaff.staff_id, 'capture_template_archived', 'capture_template', row.id, row.slug);
      }
      await client.query('COMMIT');
      res.json({ item: { id: row.id, slug: row.slug, archivedAt: row.archived_at } });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not archive form template.');
    } finally {
      if (client) client.release();
    }
  });

  // ── Field & Note Submissions ──────────────────────────────────────────────────
  router.post('/records', requireUse, jsonParser, async (req, res) => {
    const body = req.body;
    if (!validation.isPlainObject(body)) return sendError(res, 400, 'Submission body must be a JSON object.');
    const staffId = req.localStaff.staff_id;

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      let versionRow = null;
      if (body.kind === 'form' && validation.isUuid(body.templateVersionId)) {
        const verRes = await client.query(
          'SELECT id, template_id, state, fields FROM srca_demo.capture_template_version WHERE id = $1',
          [body.templateVersionId.trim().toLowerCase()],
        );
        versionRow = verRes.rows[0] || null;
      }

      const check = validation.validateAndNormalizeRecordPayload(body, versionRow);
      if (check.notFound) {
        await client.query('ROLLBACK');
        return sendError(res, 404, check.notFound);
      }
      if (check.error) {
        await client.query('ROLLBACK');
        return sendError(res, 400, check.error, check.fields);
      }

      const normalized = check.normalized;
      const requestHash = validation.hashRecordPayload(normalized);

      // Serialize concurrent retries for the same actor + clientSubmissionId.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${staffId}:${normalized.clientSubmissionId}`]);

      const prior = await client.query(`
        SELECT id, client_submission_id, request_hash, received_at, status
        FROM srca_demo.capture_record
        WHERE submitted_by = $1 AND client_submission_id = $2
      `, [staffId, normalized.clientSubmissionId]);

      if (prior.rowCount) {
        const existing = prior.rows[0];
        if (existing.request_hash === requestHash) {
          await client.query('COMMIT');
          return res.status(200).json({
            item: {
              id: existing.id,
              clientSubmissionId: existing.client_submission_id,
              receivedAt: existing.received_at,
              status: existing.status,
            },
          });
        }
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'This offline entry ID was already saved with different details. Save a new copy to submit changes.',
          code: 'SUBMISSION_CONFLICT',
        });
      }

      const recordId = randomUUID();
      const inserted = await client.query(`
        INSERT INTO srca_demo.capture_record
          (id, kind, template_version_id, submitted_by, client_submission_id, request_hash, visit_date, answers, note, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::jsonb, $9, 'pending')
        RETURNING id, client_submission_id, received_at, status
      `, [
        recordId,
        normalized.kind,
        normalized.templateVersionId,
        staffId,
        normalized.clientSubmissionId,
        requestHash,
        normalized.visitDate,
        JSON.stringify(normalized.answers),
        normalized.note,
      ]);

      await writeAudit(client, staffId, 'capture_record_submitted', 'capture_record', recordId, normalized.kind);
      await client.query('COMMIT');

      const row = inserted.rows[0];
      res.status(201).json({
        item: {
          id: row.id,
          clientSubmissionId: row.client_submission_id,
          receivedAt: row.received_at,
          status: row.status,
        },
      });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not save capture submission.');
    } finally {
      if (client) client.release();
    }
  });

  // ── Internal Queue & Review (Metadata only on list; detail on open) ───────────
  router.get('/records', requireReview, async (req, res) => {
    const { kind, status, templateId, from, to, cursor } = req.query;
    let limit = Number.parseInt(String(req.query.limit || '25'), 10);
    if (!Number.isFinite(limit) || limit < 1) limit = 25;
    if (limit > 50) limit = 50;

    const params = [];
    const where = [];
    const addParam = (val) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (kind && kind !== 'all') {
      if (!['form', 'note'].includes(kind)) return sendError(res, 400, 'Invalid kind filter.');
      where.push(`r.kind = ${addParam(kind)}`);
    }
    if (status && status !== 'all') {
      if (!['pending', 'approved', 'rejected', 'acknowledged'].includes(status)) {
        return sendError(res, 400, 'Invalid status filter.');
      }
      where.push(`r.status = ${addParam(status)}`);
    }
    if (templateId) {
      if (!validation.isUuid(templateId)) return sendError(res, 400, 'Invalid templateId filter.');
      where.push(`tv.template_id = ${addParam(templateId.trim().toLowerCase())}`);
    }
    if (from) {
      if (!validation.isValidCalendarDate(from)) return sendError(res, 400, 'Invalid from date.');
      where.push(`r.visit_date >= ${addParam(from)}::date`);
    }
    if (to) {
      if (!validation.isValidCalendarDate(to)) return sendError(res, 400, 'Invalid to date.');
      where.push(`r.visit_date <= ${addParam(to)}::date`);
    }
    if (from && to && from > to) {
      return sendError(res, 400, 'The start date cannot be after the end date.');
    }

    const decodedCursor = validation.decodeCursor(cursor);
    if (decodedCursor?.invalid) {
      return sendError(res, 400, 'Invalid pagination cursor.');
    }
    if (decodedCursor) {
      const pTime = addParam(decodedCursor.receivedAt);
      const pId = addParam(decodedCursor.id);
      where.push(`(r.received_at < ${pTime}::timestamptz OR (r.received_at = ${pTime}::timestamptz AND r.id < ${pId}::uuid))`);
    }

    const limitParam = addParam(limit + 1);
    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    try {
      const result = await pool.query(`
        SELECT
          r.id, r.kind, r.template_version_id, tv.template_id, tv.title AS template_title,
          tv.version_no, ct.slug AS template_slug,
          to_char(r.visit_date, 'YYYY-MM-DD') AS visit_date,
          r.status, r.revision, r.submitted_by,
          trim(concat_ws(' ', sub.staff_first_name, sub.staff_last_name)) AS submitter_name,
          r.reviewed_by,
          trim(concat_ws(' ', rev.staff_first_name, rev.staff_last_name)) AS reviewer_name,
          r.reviewed_at, r.review_reason, r.received_at
        FROM srca_demo.capture_record r
        LEFT JOIN srca_demo.capture_template_version tv ON tv.id = r.template_version_id
        LEFT JOIN srca_demo.capture_template ct ON ct.id = tv.template_id
        LEFT JOIN srca_demo.staff sub ON sub.staff_id = r.submitted_by
        LEFT JOIN srca_demo.staff rev ON rev.staff_id = r.reviewed_by
        ${whereClause}
        ORDER BY r.received_at DESC, r.id DESC
        LIMIT ${limitParam}
      `, params);

      const hasMore = result.rows.length > limit;
      const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
      const nextCursor = hasMore && rows.length
        ? validation.encodeCursor(rows[rows.length - 1].received_at, rows[rows.length - 1].id)
        : null;

      res.json({
        items: rows.map(row => ({
          id: row.id,
          kind: row.kind,
          templateId: row.template_id,
          templateSlug: row.template_slug,
          templateVersionId: row.template_version_id,
          templateTitle: row.kind === 'note' ? 'Field note' : (row.template_title || 'Capture form'),
          versionNo: row.version_no,
          visitDate: row.visit_date,
          status: row.status,
          revision: row.revision,
          submittedBy: row.submitted_by,
          submitterName: row.submitter_name || row.submitted_by,
          reviewedBy: row.reviewed_by,
          reviewerName: row.reviewer_name || null,
          reviewedAt: row.reviewed_at,
          reviewReason: row.review_reason,
          receivedAt: row.received_at,
        })),
        nextCursor,
      });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not load field capture records.');
    }
  });

  router.get('/records/:id', requireReview, uuidParam('id'), async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT
          r.*, to_char(r.visit_date, 'YYYY-MM-DD') AS visit_date_str,
          tv.template_id, tv.title AS template_title, tv.version_no, tv.fields AS template_fields,
          ct.slug AS template_slug,
          trim(concat_ws(' ', sub.staff_first_name, sub.staff_last_name)) AS submitter_name,
          trim(concat_ws(' ', rev.staff_first_name, rev.staff_last_name)) AS reviewer_name
        FROM srca_demo.capture_record r
        LEFT JOIN srca_demo.capture_template_version tv ON tv.id = r.template_version_id
        LEFT JOIN srca_demo.capture_template ct ON ct.id = tv.template_id
        LEFT JOIN srca_demo.staff sub ON sub.staff_id = r.submitted_by
        LEFT JOIN srca_demo.staff rev ON rev.staff_id = r.reviewed_by
        WHERE r.id = $1
      `, [req.params.id]);

      if (!result.rowCount) return sendError(res, 404, 'Capture record not found.');
      const row = result.rows[0];
      res.json({
        item: {
          id: row.id,
          kind: row.kind,
          templateId: row.template_id,
          templateSlug: row.template_slug,
          templateVersionId: row.template_version_id,
          templateTitle: row.kind === 'note' ? 'Field note' : (row.template_title || 'Capture form'),
          versionNo: row.version_no,
          fields: row.template_fields || [],
          visitDate: row.visit_date_str,
          answers: row.answers || {},
          note: row.note,
          status: row.status,
          revision: row.revision,
          submittedBy: row.submitted_by,
          submitterName: row.submitter_name || row.submitted_by,
          reviewedBy: row.reviewed_by,
          reviewerName: row.reviewer_name || null,
          reviewedAt: row.reviewed_at,
          reviewReason: row.review_reason,
          receivedAt: row.received_at,
          clientSubmissionId: row.client_submission_id,
        },
      });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not load capture record.');
    }
  });

  router.post('/records/:id/review', requireReview, uuidParam('id'), jsonParser, async (req, res) => {
    const body = req.body;
    if (!validation.isPlainObject(body)) return sendError(res, 400, 'Review payload must be a JSON object.');
    for (const k of Object.keys(body)) {
      if (!['decision', 'reason', 'expectedRevision'].includes(k)) {
        return sendError(res, 400, `Unexpected property "${k}".`);
      }
    }

    const decision = body.decision;
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : null;
    if (!['approve', 'reject', 'acknowledge'].includes(decision)) {
      return sendError(res, 400, 'Choose approve, reject, or acknowledge.');
    }
    if (reason && reason.length > validation.MAX_REVIEW_REASON_LEN) {
      return sendError(res, 400, 'Review reason must be 500 characters or less.', { reason: 'Maximum 500 characters.' });
    }
    if (body.expectedRevision !== undefined && (!Number.isInteger(body.expectedRevision) || body.expectedRevision < 1)) {
      return sendError(res, 400, 'Invalid expectedRevision.');
    }

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

      const curRes = await client.query('SELECT * FROM srca_demo.capture_record WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!curRes.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Capture record not found.');
      }
      const record = curRes.rows[0];
      const actorId = req.localStaff.staff_id;

      if (record.submitted_by === actorId) {
        await client.query('ROLLBACK');
        return sendError(res, 403, 'A different staff member must review this submission.');
      }
      if (body.expectedRevision !== undefined && record.revision !== body.expectedRevision) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'This record changed before your review was saved. Reload and try again.');
      }
      if (record.status !== 'pending') {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'This record has already been reviewed.');
      }

      let nextStatus;
      let storedReason = null;
      if (record.kind === 'note') {
        if (decision !== 'acknowledge') {
          await client.query('ROLLBACK');
          return sendError(res, 400, 'Field notes can only be acknowledged.');
        }
        nextStatus = 'acknowledged';
      } else {
        if (decision === 'approve') {
          nextStatus = 'approved';
        } else if (decision === 'reject') {
          if (!reason) {
            await client.query('ROLLBACK');
            return sendError(res, 400, 'Enter a reason when rejecting a form record.', { reason: 'Enter a rejection reason.' });
          }
          nextStatus = 'rejected';
          storedReason = reason;
        } else {
          await client.query('ROLLBACK');
          return sendError(res, 400, 'Form records must be approved or rejected.');
        }
      }

      const upd = await client.query(`
        UPDATE srca_demo.capture_record
        SET status = $2, reviewed_by = $3, reviewed_at = now(),
            review_reason = $4, revision = revision + 1
        WHERE id = $1 AND status = 'pending' AND revision = $5
        RETURNING id, status, reviewed_by, reviewed_at, review_reason, revision
      `, [record.id, nextStatus, actorId, storedReason, record.revision]);

      if (!upd.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'This record was already reviewed.');
      }

      await writeAudit(client, actorId, `capture_record_${nextStatus}`, 'capture_record', record.id, record.kind);
      await client.query('COMMIT');

      const row = upd.rows[0];
      res.json({
        item: {
          id: row.id,
          status: row.status,
          reviewedBy: row.reviewed_by,
          reviewedAt: row.reviewed_at,
          reviewReason: row.review_reason,
          revision: row.revision,
        },
      });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not save review decision.');
    } finally {
      if (client) client.release();
    }
  });

  // ── Private Metrics & Reporting ───────────────────────────────────────────────
  async function loadTemplateFieldRegistry(db, templateId) {
    const tplRes = await db.query('SELECT id, slug, archived_at FROM srca_demo.capture_template WHERE id = $1', [templateId]);
    if (!tplRes.rowCount) return null;

    const versRes = await db.query(`
      SELECT id, version_no, state, title, fields
      FROM srca_demo.capture_template_version
      WHERE template_id = $1
      ORDER BY version_no ASC
    `, [templateId]);

    const publishedVersions = versRes.rows.filter(v => v.state === 'published');
    const latestPublished = publishedVersions[publishedVersions.length - 1] || null;
    const latestAny = versRes.rows[versRes.rows.length - 1] || null;
    const fieldsById = new Map();
    const choiceLabelsByField = new Map();

    // Order ASC so later versions override option labels while preserving retired option fallbacks.
    for (const v of publishedVersions) {
      for (const f of (Array.isArray(v.fields) ? v.fields : [])) {
        fieldsById.set(f.id, f);
        if (f.type === 'choice' && Array.isArray(f.options)) {
          if (!choiceLabelsByField.has(f.id)) choiceLabelsByField.set(f.id, new Map());
          const optMap = choiceLabelsByField.get(f.id);
          for (const opt of f.options) {
            optMap.set(opt.id, opt.label);
          }
        }
      }
    }

    return {
      template: tplRes.rows[0],
      latestPublished,
      latestAny,
      fieldsById,
      choiceLabelsByField,
    };
  }

  function parseReportingWindow(query) {
    const defaults = validation.solomonCurrentMonthRange();
    const from = query.from ? String(query.from) : defaults.from;
    const to = query.to ? String(query.to) : defaults.to;
    if (!validation.isValidCalendarDate(from) || !validation.isValidCalendarDate(to)) {
      return { error: 'Enter valid YYYY-MM-DD reporting dates.' };
    }
    if (from > to) {
      return { error: 'The start date cannot be after the end date.' };
    }
    if (validation.diffDaysInclusive(from, to) > validation.MAX_REPORT_DAYS) {
      return { error: `Interactive date ranges are limited to ${validation.MAX_REPORT_DAYS} days.` };
    }
    return { from, to };
  }

  async function runMetricAggregate(db, metricDef, registry, from, to) {
    const params = [metricDef.templateId, from, to];
    let groupExpr;
    let labelExpr;
    if (metricDef.groupBy === 'none') {
      groupExpr = "'all'";
      labelExpr = "'All approved records'";
    } else if (metricDef.groupBy === 'week') {
      groupExpr = "to_char(date_trunc('week', r.visit_date)::date, 'YYYY-MM-DD')";
      labelExpr = "'Week of ' || to_char(date_trunc('week', r.visit_date)::date, 'YYYY-MM-DD')";
    } else if (metricDef.groupBy === 'month') {
      groupExpr = "to_char(date_trunc('month', r.visit_date)::date, 'YYYY-MM-01')";
      labelExpr = "to_char(date_trunc('month', r.visit_date)::date, 'YYYY-MM')";
    } else {
      params.push(metricDef.groupFieldId);
      groupExpr = "COALESCE(NULLIF(r.answers ->> $4, ''), 'unrecorded')";
      labelExpr = 'NULL';
    }

    let selectMetrics;
    if (metricDef.operation === 'count') {
      selectMetrics = 'COUNT(*)::int AS val, COUNT(*)::int AS contributing_count';
    } else {
      params.push(metricDef.numericFieldId);
      const numIdx = `$${params.length}`;
      selectMetrics = `
        SUM((r.answers ->> ${numIdx})::numeric)::text AS val,
        COUNT(*) FILTER (WHERE r.answers ? ${numIdx})::int AS contributing_count
      `;
    }

    const res = await db.query(`
      SELECT
        ${groupExpr} AS bucket_key,
        ${labelExpr} AS bucket_label,
        ${selectMetrics}
      FROM srca_demo.capture_record r
      JOIN srca_demo.capture_template_version tv ON tv.id = r.template_version_id
      WHERE r.kind = 'form'
        AND r.status = 'approved'
        AND tv.template_id = $1
        AND r.visit_date BETWEEN $2::date AND $3::date
      GROUP BY 1, 2
      ORDER BY 1 ASC
    `, params);

    const optLabels = metricDef.groupBy === 'choice'
      ? (registry.choiceLabelsByField.get(metricDef.groupFieldId) || new Map())
      : null;

    let buckets = res.rows.map((row) => {
      const count = Number(row.contributing_count || 0);
      let label = row.bucket_label;
      if (metricDef.groupBy === 'choice') {
        label = row.bucket_key === 'unrecorded'
          ? 'Unrecorded'
          : (optLabels.get(row.bucket_key) || row.bucket_key);
      }
      const value = metricDef.operation === 'count'
        ? Number(row.val || 0)
        : (count === 0 ? null : formatNumberResult(row.val));
      return {
        key: row.bucket_key,
        label,
        value,
        contributingCount: count,
      };
    });

    if (buckets.length === 0 && metricDef.groupBy === 'none') {
      buckets = [{
        key: 'all',
        label: 'All approved records',
        value: metricDef.operation === 'count' ? 0 : null,
        contributingCount: 0,
      }];
    }

    return buckets;
  }

  function formatMetricCard(row) {
    return {
      id: row.id,
      name: row.name,
      templateId: row.template_id,
      templateTitle: row.template_title || null,
      operation: row.operation,
      numericFieldId: row.numeric_field_id,
      groupBy: row.group_by,
      groupFieldId: row.group_field_id,
      revision: row.revision,
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      archivedAt: row.archived_at,
    };
  }

  router.get('/metrics', requireReport, async (req, res) => {
    const includeArchived = req.query.includeArchived === 'true';
    try {
      const result = await pool.query(`
        SELECT m.*, (
          SELECT tv.title FROM srca_demo.capture_template_version tv
          WHERE tv.template_id = m.template_id
          ORDER BY (tv.state = 'published') DESC, tv.version_no DESC
          LIMIT 1
        ) AS template_title
        FROM srca_demo.capture_metric m
        ${includeArchived ? '' : 'WHERE m.archived_at IS NULL'}
        ORDER BY (m.archived_at IS NOT NULL) ASC, m.created_at ASC
      `);
      res.json({ items: result.rows.map(formatMetricCard) });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not load metrics.');
    }
  });

  router.post('/metrics/preview', requireManage, jsonParser, async (req, res) => {
    const win = parseReportingWindow(req.body || {});
    if (win.error) return sendError(res, 400, win.error);

    const candidate = { ...req.body };
    delete candidate.from;
    delete candidate.to;

    const templateId = validation.isUuid(candidate.templateId) ? candidate.templateId.trim().toLowerCase() : null;
    const registry = templateId ? await loadTemplateFieldRegistry(pool, templateId) : null;
    if (templateId && !registry) return sendError(res, 404, 'Selected template not found.');

    const check = validation.validateMetricInput(candidate, registry?.fieldsById);
    if (check.error) return sendError(res, 400, check.error, check.fields);

    try {
      const buckets = await runMetricAggregate(pool, check.normalized, registry, win.from, win.to);
      res.json({ item: { metricId: null, from: win.from, to: win.to, buckets } });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not preview metric.');
    }
  });

  router.post('/metrics', requireManage, jsonParser, async (req, res) => {
    const templateId = validation.isUuid(req.body?.templateId) ? req.body.templateId.trim().toLowerCase() : null;
    const registry = templateId ? await loadTemplateFieldRegistry(pool, templateId) : null;
    if (templateId && !registry) return sendError(res, 404, 'Selected template not found.');

    const check = validation.validateMetricInput(req.body, registry?.fieldsById);
    if (check.error) return sendError(res, 400, check.error, check.fields);
    if (!registry?.latestPublished) {
      return sendError(res, 400, 'Publish the form template before creating metrics for it.', { templateId: 'Template must be published.' });
    }

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const id = randomUUID();
      const m = check.normalized;
      const actorId = req.localStaff.staff_id;
      const ins = await client.query(`
        INSERT INTO srca_demo.capture_metric
          (id, name, template_id, operation, numeric_field_id, group_by, group_field_id, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
      `, [id, m.name, m.templateId, m.operation, m.numericFieldId, m.groupBy, m.groupFieldId, actorId]);

      await writeAudit(client, actorId, 'capture_metric_created', 'capture_metric', id, m.templateId);
      await client.query('COMMIT');
      res.status(201).json({ item: formatMetricCard({ ...ins.rows[0], template_title: registry.latestPublished.title }) });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not create metric card.');
    } finally {
      if (client) client.release();
    }
  });

  router.put('/metrics/:id', requireManage, uuidParam('id'), jsonParser, async (req, res) => {
    if (!Number.isInteger(req.body?.expectedRevision) || req.body.expectedRevision < 1) {
      return sendError(res, 400, 'Expected revision is required.', { expectedRevision: 'Required integer.' });
    }
    const templateId = validation.isUuid(req.body?.templateId) ? req.body.templateId.trim().toLowerCase() : null;
    const registry = templateId ? await loadTemplateFieldRegistry(pool, templateId) : null;
    if (templateId && !registry) return sendError(res, 404, 'Selected template not found.');

    const check = validation.validateMetricInput(req.body, registry?.fieldsById);
    if (check.error) return sendError(res, 400, check.error, check.fields);

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const cur = await client.query('SELECT * FROM srca_demo.capture_metric WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!cur.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Metric card not found.');
      }
      if (cur.rows[0].revision !== req.body.expectedRevision) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'This metric card changed on the server. Reload before saving edits.');
      }
      const m = check.normalized;
      const upd = await client.query(`
        UPDATE srca_demo.capture_metric
        SET name = $2, template_id = $3, operation = $4, numeric_field_id = $5,
            group_by = $6, group_field_id = $7, revision = revision + 1, updated_at = now()
        WHERE id = $1 AND revision = $8
        RETURNING *
      `, [req.params.id, m.name, m.templateId, m.operation, m.numericFieldId, m.groupBy, m.groupFieldId, req.body.expectedRevision]);

      await writeAudit(client, req.localStaff.staff_id, 'capture_metric_updated', 'capture_metric', req.params.id, m.templateId);
      await client.query('COMMIT');
      res.json({ item: formatMetricCard({ ...upd.rows[0], template_title: registry.latestPublished?.title }) });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not update metric card.');
    } finally {
      if (client) client.release();
    }
  });

  router.post('/metrics/:id/archive', requireManage, uuidParam('id'), async (req, res) => {
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const cur = await client.query('SELECT * FROM srca_demo.capture_metric WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!cur.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Metric card not found.');
      }
      let row = cur.rows[0];
      if (!row.archived_at) {
        const upd = await client.query(
          'UPDATE srca_demo.capture_metric SET archived_at = now(), updated_at = now() WHERE id = $1 RETURNING *',
          [req.params.id],
        );
        row = upd.rows[0];
        await writeAudit(client, req.localStaff.staff_id, 'capture_metric_archived', 'capture_metric', row.id, row.template_id);
      }
      await client.query('COMMIT');
      res.json({ item: formatMetricCard(row) });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      captureDatabaseError(res, error, 'Could not archive metric card.');
    } finally {
      if (client) client.release();
    }
  });

  router.get('/metrics/:id/results', requireReport, uuidParam('id'), async (req, res) => {
    const win = parseReportingWindow(req.query);
    if (win.error) return sendError(res, 400, win.error);

    try {
      const mRes = await pool.query('SELECT * FROM srca_demo.capture_metric WHERE id = $1', [req.params.id]);
      if (!mRes.rowCount) return sendError(res, 404, 'Metric card not found.');
      const mRow = mRes.rows[0];
      const metricDef = {
        templateId: mRow.template_id,
        operation: mRow.operation,
        numericFieldId: mRow.numeric_field_id,
        groupBy: mRow.group_by,
        groupFieldId: mRow.group_field_id,
      };
      const registry = await loadTemplateFieldRegistry(pool, mRow.template_id);
      const buckets = await runMetricAggregate(pool, metricDef, registry, win.from, win.to);
      res.json({ item: { metricId: mRow.id, from: win.from, to: win.to, buckets } });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not calculate metric results.');
    }
  });

  router.get('/metrics/:id/records', requireReport, uuidParam('id'), async (req, res) => {
    const win = parseReportingWindow(req.query);
    if (win.error) return sendError(res, 400, win.error);

    const decodedCursor = validation.decodeCursor(req.query.cursor);
    if (decodedCursor?.invalid) return sendError(res, 400, 'Invalid pagination cursor.');
    let limit = Number.parseInt(String(req.query.limit || '25'), 10);
    if (!Number.isFinite(limit) || limit < 1) limit = 25;
    if (limit > 50) limit = 50;

    try {
      const mRes = await pool.query('SELECT * FROM srca_demo.capture_metric WHERE id = $1', [req.params.id]);
      if (!mRes.rowCount) return sendError(res, 404, 'Metric card not found.');
      const mRow = mRes.rows[0];

      const params = [mRow.template_id, win.from, win.to];
      const where = [
        "r.kind = 'form'",
        "r.status = 'approved'",
        'tv.template_id = $1',
        'r.visit_date BETWEEN $2::date AND $3::date',
      ];
      const addParam = (val) => {
        params.push(val);
        return `$${params.length}`;
      };

      const bucketKey = req.query.bucketKey;
      if (bucketKey !== undefined && bucketKey !== '') {
        if (mRow.group_by === 'none') {
          if (bucketKey !== 'all') return sendError(res, 400, 'Invalid bucketKey.');
        } else if (mRow.group_by === 'week') {
          if (!validation.isValidCalendarDate(bucketKey)) return sendError(res, 400, 'Invalid week bucketKey.');
          where.push(`date_trunc('week', r.visit_date)::date = ${addParam(bucketKey)}::date`);
        } else if (mRow.group_by === 'month') {
          if (!validation.isValidCalendarDate(bucketKey)) return sendError(res, 400, 'Invalid month bucketKey.');
          where.push(`to_char(date_trunc('month', r.visit_date)::date, 'YYYY-MM-01') = ${addParam(bucketKey)}`);
        } else if (mRow.group_by === 'choice') {
          const gParam = addParam(mRow.group_field_id);
          if (bucketKey === 'unrecorded') {
            where.push(`NULLIF(r.answers ->> ${gParam}, '') IS NULL`);
          } else if (validation.isUuid(bucketKey)) {
            where.push(`r.answers ->> ${gParam} = ${addParam(bucketKey.trim().toLowerCase())}`);
          } else {
            return sendError(res, 400, 'Invalid choice bucketKey.');
          }
        }
      }

      if (decodedCursor) {
        const pTime = addParam(decodedCursor.receivedAt);
        const pId = addParam(decodedCursor.id);
        where.push(`(r.received_at < ${pTime}::timestamptz OR (r.received_at = ${pTime}::timestamptz AND r.id < ${pId}::uuid))`);
      }

      const limitParam = addParam(limit + 1);
      const result = await pool.query(`
        SELECT
          r.id, r.kind, tv.template_id, tv.title AS template_title, tv.version_no,
          to_char(r.visit_date, 'YYYY-MM-DD') AS visit_date,
          r.status, r.submitted_by,
          trim(concat_ws(' ', sub.staff_first_name, sub.staff_last_name)) AS submitter_name,
          r.reviewed_at, r.received_at
        FROM srca_demo.capture_record r
        JOIN srca_demo.capture_template_version tv ON tv.id = r.template_version_id
        LEFT JOIN srca_demo.staff sub ON sub.staff_id = r.submitted_by
        WHERE ${where.join(' AND ')}
        ORDER BY r.received_at DESC, r.id DESC
        LIMIT ${limitParam}
      `, params);

      const hasMore = result.rows.length > limit;
      const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
      const nextCursor = hasMore && rows.length
        ? validation.encodeCursor(rows[rows.length - 1].received_at, rows[rows.length - 1].id)
        : null;

      res.json({
        items: rows.map(row => ({
          id: row.id,
          kind: row.kind,
          templateId: row.template_id,
          templateTitle: row.template_title,
          versionNo: row.version_no,
          visitDate: row.visit_date,
          status: row.status,
          submittedBy: row.submitted_by,
          submitterName: row.submitter_name || row.submitted_by,
          reviewedAt: row.reviewed_at,
          receivedAt: row.received_at,
        })),
        nextCursor,
      });
    } catch (error) {
      captureDatabaseError(res, error, 'Could not load contributing metric records.');
    }
  });

  return router;
};
