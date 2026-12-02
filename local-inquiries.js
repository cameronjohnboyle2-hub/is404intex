// Local-only proof of the inquiry-to-PostgreSQL workflow.
const { createApplicationPool, applicationConnectionOptions } = require('./database/connection');
const { randomUUID } = require('node:crypto');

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
    // A browser form must submit to its own origin; never trust forwarded headers.
    let origin;
    try { origin = new URL(req.get('origin')); } catch {}
    if (!origin || origin.origin !== `${req.protocol}://${req.get('host')}`) {
      return res.status(403).json({ error: 'Request origin could not be verified.' });
    }
    const now = Date.now();
    for (const [address, window] of submissionWindows) {
      if (window.expiresAt <= now) submissionWindows.delete(address);
    }
    const address = req.socket.remoteAddress;
    let window = submissionWindows.get(address);
    if (!window) {
      // Bound memory even if this local prototype receives many distinct clients.
      if (submissionWindows.size >= 1000) return res.status(429).set('Retry-After', '900').json({ error: 'Please try again later.' });
      window = { count: 0, expiresAt: now + 15 * 60 * 1000 };
      submissionWindows.set(address, window);
    }
    if (++window.count > 10) {
      return res.status(429).set('Retry-After', String(Math.ceil((window.expiresAt - now) / 1000)))
        .json({ error: 'Too many inquiries. Please try again later.' });
    }
    next();
  }
  // Only projects explicitly marked published and map-visible may appear here.
  router.get('/public/impact', async (_req, res) => {
    try {
      const { rows } = await pool.query(`SELECT project_id, project_name, project_summary,
          map_location_name, map_latitude, map_longitude
        FROM srca_demo.project
        WHERE project_publication_status = 'published' AND map_visible = true
          AND map_location_name IS NOT NULL AND map_latitude IS NOT NULL AND map_longitude IS NOT NULL
        ORDER BY project_name, project_id`);
      res.set('Cache-Control', 'no-store').json({ items: rows.map((row) => ({
        id: row.project_id, type: 'project', title: row.project_name,
        summary: row.project_summary || '', approved: true, visibility: 'public',
        location: { label: row.map_location_name, latitude: Number(row.map_latitude), longitude: Number(row.map_longitude) },
      })) });
    } catch (error) {
      console.error('Local impact feed failed:', error.message);
      res.status(503).json({ error: 'Impact feed unavailable.' });
    }
  });
  router.post('/inquiries', protectSubmission, express.json({ limit: '16kb' }), async (req, res) => {
    const body = req.body;
    const text = (value, max) => typeof value === 'string' && value.trim().length <= max;
    if (!body || !body.contact || !text(body.contact.name, 200) || !body.contact.name.trim() ||
        !text(body.contact.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.contact.email.trim()) ||
        !text(body.contact.phone, 100) || !text(body.organization, 200) || !text(body.location, 200) ||
        !text(body.message, 10000) || !body.message.trim() || body.consentToContact !== true ||
        !Array.isArray(body.supportInterests) || !body.supportInterests.length ||
        body.supportInterests.length > interests.size || new Set(body.supportInterests).size !== body.supportInterests.length ||
        !body.supportInterests.every((value) => interests.has(value)) || !programs.has(body.program) ||
        !Object.hasOwn(ranges, body.givingRange)) {
      return res.status(400).json({ error: 'Invalid inquiry.' });
    }
    const id = randomUUID();
    const [min, max] = ranges[body.givingRange];
    const message = body.givingRange === 'discuss'
      ? `${body.message.trim()}\n\nGiving range: prefers to discuss.` : body.message.trim();
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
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
      await client.query('COMMIT');
      return res.status(201).json({ id });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local inquiry save failed:', error.message);
      return res.status(503).json({ error: 'Inquiry could not be saved.' });
    } finally {
      client?.release();
    }
  });
  return router;
}
module.exports = { localInquiryRouter };
