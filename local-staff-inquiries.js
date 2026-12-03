// Authenticated inquiry workflows scope edits to owners, reserve global actions for Admins, and expose notification previews.
const { sendError, databaseError, recordId } = require('./api-errors');
// Staff inquiry workflows use the authenticated staff identity supplied by access middleware.
const { randomBytes } = require('node:crypto');
const { normalizeRole } = require('./local-permissions');

function fullName(firstName, lastName) {
  return [firstName, lastName].filter(Boolean).join(' ');
}

function serializeInquiry(inquiry) {
  return {
    id: inquiry.inquiry_id,
    ownerId: inquiry.inquiry_owner_staff_id,
    subject: fullName(inquiry.first_name, inquiry.last_name) || 'Unnamed contact',
    email: inquiry.inquiry_email || '',
    phone: inquiry.inquiry_phone || '',
    organization: inquiry.inquiry_organization || 'Individual',
    location: [inquiry.inquiry_region, inquiry.inquiry_country].filter(Boolean).join(', ') || 'Not provided',
    kind: inquiry.interests.join(', ') || inquiry.inquiry_type || 'General inquiry',
    pillar: inquiry.inquiry_program || 'Not specified',
    owner: fullName(inquiry.owner_first, inquiry.owner_last) || 'Unassigned',
    message: inquiry.inquiry_message || '',
    createdAt: inquiry.inquiry_submitted_at,
    status: inquiry.inquiry_responded_at ? 'responded' : 'awaiting_response',
    respondedAt: inquiry.inquiry_responded_at,
    givingMin: inquiry.inquiry_giving_min,
    givingMax: inquiry.inquiry_giving_max,
    currency: inquiry.inquiry_giving_currency,
    consent: inquiry.inquiry_contact_consent,
    removalRequestedAt: inquiry.removal_requested_at || null,
  };
}

function escapeCsvCell(value) {
  let text = String(value ?? '');
  // A leading quote keeps spreadsheet applications from evaluating contact input as formulas.
  if (/^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function inquiryCsvRow(inquiry) {
  return [
    fullName(inquiry.first_name, inquiry.last_name),
    inquiry.inquiry_email,
    inquiry.inquiry_phone,
    inquiry.inquiry_organization,
    inquiry.inquiry_region,
    inquiry.inquiry_country,
    inquiry.inquiry_program,
    inquiry.inquiry_message,
    inquiry.inquiry_submitted_at?.toISOString(),
    inquiry.inquiry_responded_at?.toISOString(),
    fullName(inquiry.staff_first_name, inquiry.staff_last_name),
  ];
}

module.exports = function staffInquiryRouter(express, pool, access, isSameOrigin, triageOptions = {}) {
  const router = express.Router();
  const analyzeInquiry = triageOptions.analyzeInquiry || require('./server/inquiry-triage/jev-adapter').createJevAdapter();

  function isAdmin(req) {
    return normalizeRole(req.localStaff?.staff_role) === 'Admin';
  }

  async function checkOwnership(client, req, lock = true) {
    // Lock and recheck ownership before a non-Admin changes an inquiry.
    const result = await client.query(`
      SELECT inquiry_owner_staff_id FROM srca_demo.inquiry WHERE inquiry_id=$1
      ${lock ? 'FOR UPDATE' : ''}
    `, [req.params.id]);
    if (!result.rowCount) throw Object.assign(new Error('Inquiry not found.'), { statusCode: 404 });
    if (!isAdmin(req) && result.rows[0].inquiry_owner_staff_id !== req.localStaff.staff_id) {
      throw Object.assign(new Error('You can only manage inquiries assigned to you.'), { statusCode: 403 });
    }
  }

  async function listInquiries(req, res) {
    try {
      const { rows } = await pool.query(`
        SELECT i.*, s.staff_first_name AS owner_first, s.staff_last_name AS owner_last,
          (SELECT requested_at FROM srca_demo.inquiry_removal_request r
            WHERE r.inquiry_id=i.inquiry_id AND r.staff_id=i.inquiry_owner_staff_id
              AND r.status='pending' LIMIT 1) AS removal_requested_at,
          ARRAY(
            SELECT interest.inquiry_support_interest
            FROM srca_demo.inquiry_support_interest interest
            WHERE interest.inquiry_id = i.inquiry_id
            ORDER BY interest.support_interest_number
          ) AS interests
        FROM srca_demo.inquiry i
        LEFT JOIN srca_demo.staff s ON s.staff_id = i.inquiry_owner_staff_id
        WHERE ($1::boolean OR i.inquiry_owner_staff_id=$2)
        ORDER BY i.inquiry_submitted_at DESC
      `, [isAdmin(req), normalizeRole(req.localStaff.staff_role) === 'Editor' ? req.localStaff.staff_id : null]);
      const summary = (await pool.query(`
        SELECT count(*)::int AS total,
          count(*) FILTER (WHERE inquiry_responded_at IS NULL)::int AS "awaitingResponse"
        FROM srca_demo.inquiry
      `)).rows[0];
      res.set('Cache-Control', 'no-store').json({ items: rows.map(serializeInquiry), summary });
    } catch (error) {
      console.error('Local inquiry read failed:', error.code || 'DATABASE_ERROR');
      sendError(res, 503, 'Inquiries unavailable.');
    }
  }

  async function exportInquiries(req, res) {
    try {
      const { rows } = await pool.query(`
        SELECT i.first_name, i.last_name, i.inquiry_email, i.inquiry_phone,
          i.inquiry_organization, i.inquiry_region, i.inquiry_country, i.inquiry_program,
          i.inquiry_message, i.inquiry_submitted_at, i.inquiry_responded_at,
          s.staff_first_name, s.staff_last_name
        FROM srca_demo.inquiry i
        LEFT JOIN srca_demo.staff s ON s.staff_id = i.inquiry_owner_staff_id
        WHERE ($1::text IS NULL OR i.inquiry_owner_staff_id = $1)
        ORDER BY i.inquiry_submitted_at DESC
      `, [isAdmin(req) ? null : req.localStaff.staff_id]);
      const header = ['Name', 'Email', 'Phone', 'Organization', 'Region', 'Country', 'Program', 'Message', 'Received', 'Responded', 'Owner'];
      const lines = [header, ...rows.map(inquiryCsvRow)];
      const csv = lines.map(line => line.map(escapeCsvCell).join(',')).join('\r\n');
      // Record the export before the data leaves the server. "Generated" means the file was produced
      // and served to this employee; it is not proof the whole download arrived. If the event cannot be
      // saved, nothing is released.
      await require('./audit').writeAudit(pool, { actorId: req.localStaff.staff_id, action: 'inquiries_exported',
        entityType: 'inquiry_export', entityId: 'csv', details: { rows: rows.length, scope: isAdmin(req) ? 'all' : 'owned' } });
      res.set({
        'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="local-inquiries.csv"',
        'X-Content-Type-Options': 'nosniff',
      }).type('text/csv').send(csv);
    } catch (error) {
      console.error('Local inquiry export failed:', error.code || 'DATABASE_ERROR');
      sendError(res, 503, 'Export unavailable.');
    }
  }

  async function listAssignableStaff(_req, res) {
    try {
      const { rows } = await pool.query(`
        SELECT staff_id, staff_first_name, staff_last_name FROM srca_demo.staff
        WHERE staff_access_active = true
          AND lower(trim(staff_role)) IN ('admin', 'editor', 'staff')
          AND staff_email IS NOT NULL AND trim(staff_email) <> ''
        ORDER BY staff_first_name, staff_last_name
      `);
      const items = rows.map(staff => ({
        id: staff.staff_id,
        name: fullName(staff.staff_first_name, staff.staff_last_name),
      }));
      res.set('Cache-Control', 'no-store').json({ items });
    } catch {
      sendError(res, 503, 'Staff list unavailable.');
    }
  }

  async function listNotificationPreviews(req, res) {
    try {
      await checkOwnership(pool, req, false);
      const { rows } = await pool.query(`
        SELECT kind, recipient, subject, body, created_at
        FROM srca_demo.local_notification_outbox
        WHERE inquiry_id = $1
          AND ($2::text IS NULL OR EXISTS (
            SELECT 1 FROM srca_demo.inquiry i
            WHERE i.inquiry_id=$1 AND i.inquiry_owner_staff_id=$2
          ))
        ORDER BY created_at DESC
      `, [req.params.id, isAdmin(req) ? null : req.localStaff.staff_id]);
      res.set('Cache-Control', 'no-store').json({ items: rows, delivery: 'local_preview_only' });
    } catch (error) {
      sendError(res, error.statusCode || 503, error.statusCode ? error.message : 'Notification previews unavailable.');
    }
  }

  async function assignInquiry(req, res) {
    if (!isSameOrigin(req, req.headers.origin)) {
      return sendError(res, 403, 'Request origin could not be verified.');
    }
    const staffId = req.body?.staffId;
    if (staffId !== null && (typeof staffId !== 'string' || !staffId || staffId.length > 200)) {
      return sendError(res, 400, 'Choose a staff member.');
    }
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await checkOwnership(client, req);
      // Lock eligibility while assignment, audit and local notification preview are saved together.
      const staff = staffId === null ? null : await client.query(`
        SELECT staff_first_name, staff_email FROM srca_demo.staff
        WHERE staff_id = $1 AND staff_access_active = true
          AND lower(trim(staff_role)) IN ('admin', 'editor', 'staff')
          AND staff_email IS NOT NULL AND trim(staff_email) <> ''
        FOR SHARE
      `, [staffId]);
      if (staff && !staff.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 400, 'That staff member is unavailable.');
      }
      const updated = await client.query(`
        UPDATE srca_demo.inquiry
        SET inquiry_owner_staff_id = $2,
          inquiry_assigned_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END,
          inquiry_owner_notified_at = NULL
        WHERE inquiry_id = $1 AND inquiry_owner_staff_id IS DISTINCT FROM $2
        RETURNING inquiry_id
      `, [req.params.id, staffId]);
      if (!updated.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'Inquiry not found or already assigned to this staff member.');
      }
      await client.query(`
        INSERT INTO srca_demo.audit_log
          (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at, details)
        VALUES ($1, $2, $3, 'inquiry', $4, now(), $5)
      `, [randomBytes(16).toString('hex'), req.localStaff.staff_id, staffId === null ? 'unassigned' : 'assigned',
        req.params.id, staffId === null ? 'Owner removed by Admin' : `Assigned staff ID: ${staffId}`]);
      await client.query(`
        UPDATE srca_demo.inquiry_removal_request SET status='resolved',resolved_at=now(),resolved_by_staff_id=$2
        WHERE inquiry_id=$1 AND status='pending'
      `, [req.params.id, req.localStaff.staff_id]);
      // Local preview only: do not mark a notification sent or contact any email provider.
      if (staff) await client.query(`
        INSERT INTO srca_demo.local_notification_outbox
          (notification_id, inquiry_id, kind, recipient, subject, body)
        VALUES ($1, $2, 'assignment', $3, $4, $5)
      `, [
        randomBytes(16).toString('hex'), req.params.id, staff.rows[0].staff_email,
        'An inquiry has been assigned to you',
        'An inquiry has been assigned to you. Sign in to the staff portal to review it.',
      ]);
      await client.query('COMMIT');
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local assignment failed:', error.code || 'DATABASE_ERROR');
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      databaseError(res, error, 'Assignment could not be saved. Please try again.');
    } finally {
      client?.release();
    }
  }

  async function requestRemoval(req, res) {
    if (!isSameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    if (normalizeRole(req.localStaff.staff_role) !== 'Editor') return sendError(res, 403, 'Only an assigned Editor can request removal.');
    const reason = req.body?.reason ?? '';
    if (typeof reason !== 'string' || reason.length > 1000) return sendError(res, 400, 'Keep the reason under 1000 characters.');
    let client;
    try {
      client = await pool.connect(); await client.query('BEGIN');
      await checkOwnership(client, req);
      await client.query(`
        INSERT INTO srca_demo.inquiry_removal_request(request_id,inquiry_id,staff_id,reason)
        VALUES ($1,$2,$3,$4)
      `, [randomBytes(16).toString('hex'), req.params.id, req.localStaff.staff_id, reason.trim()]);
      await client.query(`
        INSERT INTO srca_demo.audit_log(audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at)
        VALUES ($1,$2,'assignment_removal_requested','inquiry',$3,now())
      `, [randomBytes(16).toString('hex'), req.localStaff.staff_id, req.params.id]);
      await client.query('COMMIT'); res.status(201).json({ requested: true });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      const status = error.statusCode || (error.code === '23505' ? 409 : 503);
      sendError(res, status, error.statusCode ? error.message : error.code === '23505' ? 'A removal request is already pending.' : 'Removal request could not be saved.');
    } finally { if (client) client.release(); }
  }

  async function listRemovalRequests(req, res) {
    try {
      const result = await pool.query(`
        SELECT request_id AS id,staff_id AS "staffId",reason,requested_at AS "requestedAt"
        FROM srca_demo.inquiry_removal_request WHERE inquiry_id=$1 AND status='pending'
        ORDER BY requested_at
      `, [req.params.id]);
      res.set('Cache-Control','no-store').json({ items: result.rows });
    } catch { sendError(res, 503, 'Removal requests unavailable.'); }
  }

  async function declineRemoval(req, res) {
    if (!isSameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    let client;
    try {
      client = await pool.connect(); await client.query('BEGIN'); await checkOwnership(client, req);
      const updated = await client.query(`
        UPDATE srca_demo.inquiry_removal_request SET status='denied',resolved_at=now(),resolved_by_staff_id=$3
        WHERE inquiry_id=$1 AND request_id=$2 AND status='pending' RETURNING request_id
      `, [req.params.id,req.params.requestId,req.localStaff.staff_id]);
      if (!updated.rowCount) { await client.query('ROLLBACK'); return sendError(res, 404, 'Pending request not found.'); }
      await client.query(`
        INSERT INTO srca_demo.audit_log(audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at)
        VALUES ($1,$2,'assignment_removal_declined','inquiry',$3,now())
      `, [randomBytes(16).toString('hex'),req.localStaff.staff_id,req.params.id]);
      await client.query('COMMIT'); res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      sendError(res, error.statusCode || 503, error.statusCode ? error.message : 'Request could not be declined.');
    } finally { if (client) client.release(); }
  }

  async function markResponded(req, res) {
    if (!isSameOrigin(req, req.headers.origin)) {
      return sendError(res, 403, 'Request origin could not be verified.');
    }
    if (req.body?.status !== 'responded') return sendError(res, 400, 'Invalid update.');
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await checkOwnership(client, req);
      const updated = await client.query(`
        UPDATE srca_demo.inquiry
        SET inquiry_responded_at = now(), inquiry_responded_by_staff_id = $2
        WHERE inquiry_id = $1 AND inquiry_responded_at IS NULL
        RETURNING inquiry_id
      `, [req.params.id, req.localStaff.staff_id]);
      if (!updated.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Inquiry not found or already marked responded.');
      }
      await client.query(`
        INSERT INTO srca_demo.audit_log
          (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at)
        VALUES ($1, $2, 'marked_responded', 'inquiry', $3, now())
      `, [randomBytes(16).toString('hex'), req.localStaff.staff_id, req.params.id]);
      await client.query('COMMIT');
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Local inquiry update failed:', error.code || 'DATABASE_ERROR');
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      databaseError(res, error, 'Inquiry update failed. Please try again.');
    } finally {
      client?.release();
    }
  }

  // IS 403: triage stays in its own table and returns only advisory fields, preserving inquiry source data.
  async function triageAvailability() {
    const result = await pool.query(`
      SELECT to_regclass('srca_demo.inquiry_triage') IS NOT NULL AS present,
        CASE WHEN to_regclass('srca_demo.inquiry_triage') IS NULL THEN false
          ELSE has_table_privilege(current_user, 'srca_demo.inquiry_triage', 'SELECT')
            AND has_table_privilege(current_user, 'srca_demo.inquiry_triage', 'INSERT') END AS allowed
    `);
    return result.rows[0]?.present && result.rows[0]?.allowed;
  }

  function validateExcerpt(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 800) return 'Enter a short excerpt of 800 characters or fewer.';
    if (/(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?\d[\d ().-]{7,}\d)|https?:\/\/|www\.)/i.test(value)) return 'Remove email addresses, phone numbers, and links before analyzing.';
    return null;
  }

  async function readTriage(req, res) {
    try {
      if (!await triageAvailability()) return sendError(res, 503, 'Triage is unavailable. Use manual follow-up.');
      await checkOwnership(pool, req, false);
      const result = await pool.query('SELECT result, analyzed_at FROM srca_demo.inquiry_triage WHERE inquiry_id=$1', [req.params.id]);
      res.set('Cache-Control', 'no-store').json({ triage: result.rows[0] ? { ...result.rows[0].result, analyzedAt: result.rows[0].analyzed_at } : null });
    } catch (error) { sendError(res, error.statusCode || 503, error.statusCode ? error.message : 'Triage is unavailable. Use manual follow-up.'); }
  }

  async function createTriage(req, res) {
    if (!isSameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    const validation = validateExcerpt(req.body?.text);
    if (validation) return sendError(res, 400, validation);
    try {
      // Check migration and app-role grants before any provider call.
      if (!await triageAvailability()) return sendError(res, 503, 'Triage is unavailable. Use manual follow-up.');
      await checkOwnership(pool, req, false);
      const cached = await pool.query('SELECT result, analyzed_at FROM srca_demo.inquiry_triage WHERE inquiry_id=$1', [req.params.id]);
      if (cached.rows[0]) return res.set('Cache-Control', 'no-store').json({ triage: { ...cached.rows[0].result, analyzedAt: cached.rows[0].analyzed_at } });
      const context = await pool.query(`
        SELECT i.inquiry_program,
          ARRAY(SELECT inquiry_support_interest FROM srca_demo.inquiry_support_interest x WHERE x.inquiry_id=i.inquiry_id ORDER BY support_interest_number) AS interests
        FROM srca_demo.inquiry i WHERE i.inquiry_id=$1
      `, [req.params.id]);
      if (!context.rowCount) return sendError(res, 404, 'Inquiry not found.');
      const allowedInterests = new Set(['donation', 'university', 'business', 'volunteer', 'mentor', 'other']);
      const allowedPrograms = new Set(['education', 'basic-needs', 'housing', 'water', 'humanitarian', 'livelihoods']);
      const routing = {
        supportInterests: (context.rows[0].interests || []).filter(value => allowedInterests.has(value)),
        programCodes: allowedPrograms.has(context.rows[0].inquiry_program) ? [context.rows[0].inquiry_program] : [],
      };
      const suggestion = await analyzeInquiry(req.body.text.trim(), routing);
      let client;
      try {
        client = await pool.connect(); await client.query('BEGIN');
        await checkOwnership(client, req);
        await client.query(`INSERT INTO srca_demo.inquiry_triage(inquiry_id,result,analyzed_at)
          VALUES ($1,$2::jsonb,now()) ON CONFLICT (inquiry_id) DO NOTHING`, [req.params.id, JSON.stringify(suggestion)]);
        const saved = await client.query('SELECT result, analyzed_at FROM srca_demo.inquiry_triage WHERE inquiry_id=$1', [req.params.id]);
        await client.query('COMMIT');
        return res.set('Cache-Control', 'no-store').json({ triage: { ...saved.rows[0].result, analyzedAt: saved.rows[0].analyzed_at } });
      } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { client?.release(); }
    } catch (error) {
      sendError(res, error.statusCode || 503, error.statusCode ? error.message : 'Triage is unavailable. Use manual follow-up.');
    }
  }

  router.get('/staff/inquiries', access.read, listInquiries);
  router.get('/staff/inquiries-export', access.export, exportInquiries);
  router.get('/staff/assignable-staff', access.assign, listAssignableStaff);
  router.get('/staff/inquiries/:id/notifications', access.manage, recordId(), listNotificationPreviews);
  router.post('/staff/inquiries/:id/assign', access.assign, recordId(), express.json({ limit: '4kb' }), assignInquiry);
  router.post('/staff/inquiries/:id/removal-request', access.requestRemoval, recordId(), express.json({ limit: '4kb' }), requestRemoval);
  router.get('/staff/inquiries/:id/removal-requests', access.assign, recordId(), listRemovalRequests);
  router.post('/staff/inquiries/:id/removal-requests/:requestId/decline', access.assign, recordId(), recordId('requestId'), declineRemoval);
  router.patch('/staff/inquiries/:id', access.manage, recordId(), express.json({ limit: '4kb' }), markResponded);
  router.get('/staff/inquiries/:id/triage', access.manage, recordId(), readTriage);
  router.post('/staff/inquiries/:id/triage', access.manage, recordId(), express.json({ limit: '4kb' }), createTriage);
  return router;
};
