// The guarded media prototype uses Express and PostgreSQL to demonstrate review, consent and withdrawal with fictional local media, not connected uploads.
const { sendError, databaseError } = require('./api-errors');
// Limited to two fictional records. No real images are uploaded or published.
const { randomUUID, createHash } = require('node:crypto');
const path = require('node:path');
const { normalizeRole } = require('./local-permissions');

// Build and return an Express router using the injected database/access helpers for this local media workflow.
module.exports = function localMedia(express, pool, requireStaff, sameOrigin, permissions = {}) {
  const router = express.Router();
  const canRead = permissions.read || requireStaff;
  const canReview = permissions.review || requireStaff;
  const canPublish = permissions.publish || requireStaff;
  const ids = { story: 'LOCAL-STORY-001', photo: 'LOCAL-PHOTO-001' };

  // Read the selected local story/photo and its review, parent-publication and consent state.
  async function inspect(db, kind) {
    const id = ids[kind];
    if (!id) return null;
    // Table and column names come only from this fixed allowlist, never request text.
    const column = kind === 'story' ? 'story_id' : 'photo_id';
    const table = kind === 'story' ? 'story' : 'photo';
    const item = await db.query(`SELECT * FROM srca_demo.${table} WHERE ${column} = $1`, [id]);
    if (!item.rowCount) return null;
    const consent = await db.query(`
      SELECT consent_id, subject_ref, guardian_required, guardian_ref, decision,
             recorded_at, withdrawn_at, recorded_by_staff_id, method
      FROM srca_demo.consent WHERE ${column} = $1 ORDER BY consent_id`, [id]);
    const valid = consent.rows.length > 0 && consent.rows.every(record =>
      record.subject_ref && record.decision === 'granted' && record.recorded_at &&
      record.recorded_by_staff_id && !record.withdrawn_at &&
      (record.guardian_required === false || (record.guardian_required === true && record.guardian_ref)));
    // Any change in consent invalidates the prior review instead of silently republishing.
    const fingerprint = createHash('sha256').update(JSON.stringify(consent.rows)).digest('hex');
    const review = await db.query(`
      SELECT consent_fingerprint FROM srca_demo.local_media_review WHERE media_kind = $1 AND media_id = $2`, [kind, id]);
    const reviewed = valid && review.rows[0]?.consent_fingerprint === fingerprint;
    const row = item.rows[0];
    return {
      kind, id, title: kind === 'story' ? row.story_title : 'Fictional AI illustration (photo test)',
      body: kind === 'story' ? row.story_body : '', alt: kind === 'photo' ? row.photo_alt_text : '',
      status: kind === 'story' ? row.story_publication_status : row.photo_publication_status,
      withdrawn: kind === 'story' ? row.story_withdrawn_at : row.photo_withdrawn_at,
      publishedAt: kind === 'story' ? row.story_published_at : row.photo_published_at,
      validConsent: Boolean(valid), reviewed, fingerprint, consentCount: consent.rows.length,
    };
  }

  // Return fictional local media with review/consent state for staff inspection.
  router.get('/staff/media', canRead, async (req, res) => {
    try {
      const items = (await Promise.all(Object.keys(ids).map(kind => inspect(pool, kind)))).filter(Boolean);
      const visible = normalizeRole(req.localStaff?.staff_role) === 'Viewer'
        ? items.filter(item => item.status === 'published' && !item.withdrawn && item.reviewed)
          .map(({ kind,id,title,body,alt,status }) => ({ kind,id,title,body,alt,status }))
        : items;
      res.set('Cache-Control', 'no-store').json({ items: visible });
    } catch { sendError(res, 503, 'Media review unavailable.'); }
  });

  // Use review permission for review actions and publication permission for the other media actions.
  function authorizeAction(req, res, next) {
    return (req.params.action === 'review' ? canReview : canPublish)(req, res, next);
  }

  // Authorize the selected media action and check current consent before changing review/publication state.
  router.post('/staff/media/:kind/:action', authorizeAction, express.json({ limit: '4kb' }), async (req, res) => {
    if (!sameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    const { kind, action } = req.params;
    if (!Object.hasOwn(ids, kind) || !['review', 'publish', 'withdraw'].includes(action)) {
      return sendError(res, 404, 'Not found.');
    }
    if (action === 'review' && normalizeRole(req.localStaff?.staff_role) !== 'Admin') {
      return sendError(res, 403, 'An Admin must verify consent.');
    }
    if (action === 'review' && req.body?.confirmed !== true) {
      return sendError(res, 400, 'Confirm the fictional consent review.');
    }
    const table = kind === 'story' ? 'story' : 'photo';
    let client;
    try {
      client = await pool.connect();
      // Keep related data, consent and audit changes in one transaction so a failed step cannot leave a partially completed action.
      await client.query('BEGIN');
      if (action === 'publish') {
        const parent = await client.query(`
          SELECT content_publication_state, content_withdrawn_at FROM srca_demo.content
          WHERE content_${kind}_id = $1 AND content_id = 'LOCAL-HOME-TEXT' FOR SHARE`, [ids[kind]]);
        const parentWithdrawn = parent.rowCount &&
          (parent.rows[0].content_publication_state !== 'published' || parent.rows[0].content_withdrawn_at);
        if (parentWithdrawn) {
          await client.query('ROLLBACK');
          return sendError(res, 409, 'Publish the linked homepage content before publishing this item.');
        }
      }
      await client.query(`SELECT ${kind}_id FROM srca_demo.${table} WHERE ${kind}_id = $1 FOR UPDATE`, [ids[kind]]);
      const item = await inspect(client, kind);
      if (!item) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Not found.');
      }
      if (action === 'review' && !item.validConsent) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'A valid consent record is required.');
      }
      if (action === 'publish' && (!item.reviewed || (kind === 'photo' && !item.alt?.trim()))) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'Review valid consent and provide photo alt text before publishing.');
      }
      if (action === 'review') {
        await client.query(`
          INSERT INTO srca_demo.local_media_review
            (media_kind, media_id, reviewed_by_staff_id, reviewed_at, consent_fingerprint)
          VALUES ($1, $2, $3, now(), $4)
          ON CONFLICT (media_kind, media_id) DO UPDATE
          SET reviewed_by_staff_id = EXCLUDED.reviewed_by_staff_id,
              reviewed_at = EXCLUDED.reviewed_at, consent_fingerprint = EXCLUDED.consent_fingerprint`,
          [kind, item.id, req.localStaff.staff_id, item.fingerprint]);
      }
      if (action === 'publish') {
        await client.query(`
          UPDATE srca_demo.${table}
          SET ${kind}_publication_status = 'published', ${kind}_published_at = now(), ${kind}_withdrawn_at = NULL
          WHERE ${kind}_id = $1`, [item.id]);
      }
      if (action === 'withdraw') {
        await client.query(`
          UPDATE srca_demo.${table} SET ${kind}_publication_status = 'withdrawn', ${kind}_withdrawn_at = now()
          WHERE ${kind}_id = $1`, [item.id]);
      }
      await client.query(`
        INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at)
        VALUES ($1, $2, $3, $4, $5, now())`,
        [randomUUID(), req.localStaff.staff_id, `media_${action}`, kind, item.id]);
      await client.query('COMMIT');
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local media error:', error.code || 'DATABASE_ERROR');
      databaseError(res, error, 'Media update failed. Please try again.');
    } finally { client?.release(); }
  });

  // Return local media only when its parent, consent and current publication state allow sharing.
  async function publicItem(kind) {
    const item = await inspect(pool, kind);
    if (!item || item.status !== 'published' || !item.publishedAt || item.withdrawn ||
        !item.reviewed || (kind === 'photo' && !item.alt?.trim())) return null;
    const parent = await pool.query(`
      SELECT content_publication_state, content_withdrawn_at FROM srca_demo.content
      WHERE content_${kind}_id = $1 AND content_id = 'LOCAL-HOME-TEXT'`, [item.id]);
    const parentWithdrawn = parent.rowCount &&
      (parent.rows[0].content_publication_state !== 'published' || parent.rows[0].content_withdrawn_at);
    return parentWithdrawn ? null : item;
  }

  // Internal reader for the shared feed. Callers must select only safe public fields.
  router.readPublicItem = publicItem;
  // Return fictional local story/photo metadata only after its publication and consent gates pass.
  router.get('/public/local-media', async (_req, res) => {
    try {
      const [story, photo] = await Promise.all([publicItem('story'), publicItem('photo')]);
      res.set('Cache-Control', 'no-store').json({
        story: story ? { title: story.title, body: story.body } : null,
        photo: photo ? { title: photo.title, alt: photo.alt, url: '/api/public/local-photo' } : null,
      });
    } catch { sendError(res, 503, 'Public media unavailable.'); }
  });
  // Deliver the fictional local photo only while its current review, consent and parent publication permit sharing.
  router.get('/public/local-photo', async (_req, res) => {
    try {
      if (!await publicItem('photo')) return res.sendStatus(404);
      res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, 'frontend/public-site/assets/dispatch-lead.png'));
    } catch { res.sendStatus(503); }
  });
  return router;
};
