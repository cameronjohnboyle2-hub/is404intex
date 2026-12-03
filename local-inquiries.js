// Local inquiry routes validate public submissions and provide fictional impact data from PostgreSQL.
const { sendError, databaseError } = require('./api-errors');
// Local-only proof of the inquiry-to-PostgreSQL workflow.
const { createApplicationPool, applicationConnectionOptions } = require('./database/connection');
const { randomUUID, createHash } = require('node:crypto');
const validation = require('./validation');

const interests = new Set(['donation', 'university', 'business', 'volunteer', 'mentor', 'other']);
const programs = new Set(['', 'education', 'basic-needs', 'housing', 'water', 'humanitarian', 'livelihoods']);
const ranges = {
  '': [null, null], 'under-500': [0, 499.99], '500-2499': [500, 2499],
  '2500-9999': [2500, 9999], '10000-plus': [10000, null], 'discuss': [null, null],
};

function localInquiryRouter(express, { pool: injectedPool } = {}) {
  applicationConnectionOptions();
  const pool = injectedPool || createApplicationPool();
  const router = express.Router();
  const submissionWindows = new Map();
  function protectSubmission(req, res, next) {
    // Check origin and rate limits before accepting untrusted contact details.
    // A browser form must submit to its own origin; never trust forwarded headers.
    let origin;
    try { origin = new URL(req.get('origin')); } catch {}
    if (!origin || origin.origin !== `${req.protocol}://${req.get('host')}`) {
      return sendError(res, 403, 'Request origin could not be verified.');
    }
    const now = Date.now();
    for (const [address, window] of submissionWindows) {
      if (window.expiresAt <= now) submissionWindows.delete(address);
    }
    const address = req.ip || req.socket.remoteAddress;
    let window = submissionWindows.get(address);
    if (!window) {
      // Bound memory even if this local prototype receives many distinct clients.
      if (submissionWindows.size >= 1000) return sendError(res.set('Retry-After', '900'), 429, 'Please try again later.');
      window = { count: 0, expiresAt: now + 15 * 60 * 1000 };
      submissionWindows.set(address, window);
    }
    if (++window.count > 10) {
      return sendError(res.set('Retry-After', String(Math.ceil((window.expiresAt - now) / 1000))), 429, 'Too many inquiries. Please try again later.');
    }
    next();
  }
  // Only explicitly published project/business details and generalized,
  // map-visible locations may appear here. Text stays private until published.
  router.get('/public/impact', async (_req, res) => {
    try {
      const projects = await pool.query(`SELECT project_id, project_name, project_summary,
          map_location_name, map_latitude, map_longitude
        FROM srca_demo.project
        WHERE project_publication_status = 'published' AND map_visible = true
          AND map_location_name IS NOT NULL AND map_latitude IS NOT NULL AND map_longitude IS NOT NULL
          AND map_latitude BETWEEN -12.3 AND -6.1
          AND map_longitude BETWEEN 155.2 AND 167.8
        ORDER BY project_name, project_id`);
      const businesses = await pool.query(`
        SELECT b.map_business_id, b.map_business_name, b.map_location_name,
               b.map_latitude, b.map_longitude, profile.summary
        FROM srca_demo.business b
        JOIN LATERAL (
          SELECT c.content_live_text AS summary
          FROM srca_demo.content c
          WHERE c.content_business_id = b.map_business_id
            AND c.content_type = 'text'
            AND c.content_publication_state = 'published'
            AND c.content_published_at IS NOT NULL
            AND c.content_withdrawn_at IS NULL
            AND nullif(trim(c.content_live_text), '') IS NOT NULL
          ORDER BY c.content_published_at DESC, c.content_id
          LIMIT 1
        ) profile ON true
        WHERE b.map_visible = true
          AND nullif(trim(b.map_location_name), '') IS NOT NULL
          AND b.map_latitude BETWEEN -12.3 AND -6.1
          AND b.map_longitude BETWEEN 155.2 AND 167.8
        ORDER BY b.map_business_name, b.map_business_id`);
      // An approved photo is included only while every publication and permission gate passes.
      const photoFor = async (kind, id) => {
        const photo = await require('./local-photos').readPublicSlotPhoto(pool, kind, id);
        return photo ? { imageUrl: photo.url, imageAlt: photo.alt } : {};
      };
      for (const row of projects.rows) row.photoFields = await photoFor('project', row.project_id);
      for (const row of businesses.rows) row.photoFields = await photoFor('business', row.map_business_id);
      const items = [
        ...projects.rows.map((row) => ({
          id: `project/${row.project_id}`, type: 'project', title: row.project_name,
        summary: row.project_summary || '', approved: true, visibility: 'public', ...row.photoFields,
        location: { label: row.map_location_name, latitude: Number(row.map_latitude), longitude: Number(row.map_longitude) },
        })),
        ...businesses.rows.map((row) => ({
          id: `business/${row.map_business_id}`, type: 'business', title: row.map_business_name,
          summary: row.summary, approved: true, visibility: 'public', ...row.photoFields,
          location: { label: row.map_location_name, latitude: Number(row.map_latitude), longitude: Number(row.map_longitude) },
        })),
      ];
      res.set('Cache-Control', 'no-store').json({ items });
    } catch (error) {
      console.error('Local impact feed failed:', error.code || 'DATABASE_ERROR');
      sendError(res, 503, 'Impact feed unavailable.');
    }
  });
  router.post('/inquiries', protectSubmission, express.json({ limit: '16kb' }), async (req, res) => {
    const body = req.body;
    const fields = {};
    if (!validation.text(body?.contact?.name, 200, true)) fields.name = 'Enter your name (maximum 200 characters).';
    if (!validation.email(body?.contact?.email)) fields.email = 'Enter a valid email address.';
    if (!validation.text(body?.contact?.phone, 100)) fields.phone = 'Use at most 100 characters for the phone number.';
    if (!validation.text(body?.organization, 200)) fields.organization = 'Use at most 200 characters for the organization.';
    if (!validation.text(body?.location, 200)) fields.location = 'Use at most 200 characters for the location.';
    if (!validation.text(body?.message, 10000, true)) fields.message = 'Enter a message (maximum 10000 characters).';
    if (body?.consentToContact !== true) fields.consentToContact = 'Confirm that SR&C may contact you.';
    if (!Array.isArray(body?.supportInterests) || !body.supportInterests.length ||
        body.supportInterests.length > interests.size || new Set(body.supportInterests).size !== body.supportInterests.length ||
        !body.supportInterests.every(value => interests.has(value))) fields.supportInterests = 'Choose one or more valid support interests.';
    if (!programs.has(body?.program)) fields.program = 'Choose a valid program.';
    if (!Object.hasOwn(ranges, body?.givingRange)) fields.givingRange = 'Choose a valid giving range.';
    if (body?.requestId !== undefined && (typeof body.requestId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))) fields.requestId = 'Reload the form to start a new submission.';
    if (Object.keys(fields).length) return sendError(res, 400, 'Please correct the highlighted inquiry fields.', fields);
    const id = body.requestId || randomUUID();
    const requestHash = createHash('sha256').update(JSON.stringify({ ...body, requestId: undefined })).digest('hex');
    const [min, max] = ranges[body.givingRange];
    const message = body.givingRange === 'discuss'
      ? `${body.message.trim()}\n\nGiving range: prefers to discuss.` : body.message.trim();
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      if (body.requestId) {
        // Serialize retries; the audit stores a hash, never another copy of the message.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [id]);
        const existing = await client.query('SELECT inquiry_id FROM srca_demo.inquiry WHERE inquiry_id=$1', [id]);
        if (!existing.rowCount) {
          // Deleted by an Admin: a late retry of the same submission must not re-create it.
          const deleted = await client.query("SELECT 1 FROM srca_demo.audit_log WHERE entity_type='inquiry' AND entity_id=$1 AND action='permanent_delete'", [id]);
          if (deleted.rowCount) { await client.query('ROLLBACK'); return res.status(201).json({ id }); }
        }
        if (existing.rowCount) {
          const matching = await client.query(`
            SELECT audit_id FROM srca_demo.audit_log
            WHERE entity_type='inquiry' AND entity_id=$1 AND action='inquiry_submission' AND details=$2
          `, [id, requestHash]);
          await client.query('ROLLBACK');
          if (matching.rowCount) return res.status(201).json({ id });
          return sendError(res, 409, 'This inquiry was already submitted with different details. Reload the form to start a new inquiry.');
        }
      }
      await client.query(`INSERT INTO srca_demo.inquiry
        (inquiry_id, inquiry_submitted_at, first_name, inquiry_email, inquiry_phone,
         inquiry_organization, inquiry_region, inquiry_giving_min, inquiry_giving_max,
         inquiry_giving_currency, inquiry_program, inquiry_message, inquiry_contact_consent, inquiry_contact_consented_at)
        VALUES ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true, now())`,
        [id, body.contact.name.trim(), body.contact.email.trim(), body.contact.phone.trim() || null,
         body.organization.trim() || null, body.location.trim() || null, min, max,
         min !== null || max !== null ? 'USD' : null, body.program || null, message]);
      for (const [index, interest] of body.supportInterests.entries()) {
        await client.query('INSERT INTO srca_demo.inquiry_support_interest (inquiry_id, support_interest_number, inquiry_support_interest) VALUES ($1, $2, $3)', [id, index + 1, interest]);
      }
      await client.query(`INSERT INTO srca_demo.local_notification_outbox
        (notification_id, inquiry_id, kind, recipient, subject, body)
        VALUES ($1, $2, 'acknowledgment', $3, $4, $5)`,
        [randomUUID(), id, body.contact.email.trim(), 'We received your inquiry',
         `Thank you for contacting Solomon Rise & Care. Your inquiry has been received and will be reviewed by our team.`]);
      if (body.requestId) await client.query(`
        INSERT INTO srca_demo.audit_log(audit_id,action,entity_type,entity_id,occurred_at,details)
        VALUES ($1,'inquiry_submission','inquiry',$2,now(),$3)
      `, [randomUUID(),id,requestHash]);
      await client.query('COMMIT');
      return res.status(201).json({ id });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local inquiry save failed:', error.code || 'DATABASE_ERROR');
      return databaseError(res, error, 'Inquiry could not be saved. Please try again.');
    } finally {
      client?.release();
    }
  });
  return router;
}
module.exports = { localInquiryRouter };
