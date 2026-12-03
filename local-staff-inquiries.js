// The staff inquiry API uses Express and PostgreSQL for ownership, follow-up, Admin CSV exports and local notification previews; previews do not send email.
const { sendError, databaseError, recordId } = require('./api-errors');
// Staff inquiry workflows use the authenticated staff identity supplied by access middleware.
const { randomBytes } = require('node:crypto');
const { normalizeRole } = require('./local-permissions');

// Join available name parts into a display label without empty placeholders.
function fullName(firstName, lastName) {
  return [firstName, lastName].filter(Boolean).join(' ');
}

// Map a database inquiry and owner details to the staff response shape.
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

// Quote a CSV cell and neutralize spreadsheet formula prefixes in user-supplied text.
function escapeCsvCell(value) {
  let text = String(value ?? '');
  // A leading quote keeps spreadsheet applications from evaluating contact input as formulas.
  if (/^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

// Return inquiry fields in the export column order before CSV escaping.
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

// Build and return an Express router using the injected database/access helpers for this local staff inquiries workflow.
module.exports = function staffInquiryRouter(express, pool, access, isSameOrigin) {
  const router = express.Router();

  // Check the authenticated database role rather than a browser-supplied role.
  function isAdmin(req) {
    return normalizeRole(req.localStaff?.staff_role) === 'Admin';
  }

  // Read and optionally lock an inquiry, rejecting access when the actor lacks ownership or Admin rights.
  async function checkOwnership(client, req, lock = true) {
    const result = await client.query(`
      SELECT inquiry_owner_staff_id FROM srca_demo.inquiry WHERE inquiry_id=$1
      ${lock ? 'FOR UPDATE' : ''}
    `, [req.params.id]);
    if (!result.rowCount) throw Object.assign(new Error('Inquiry not found.'), { statusCode: 404 });
    if (!isAdmin(req) && result.rows[0].inquiry_owner_staff_id !== req.localStaff.staff_id) {
      throw Object.assign(new Error('You can only manage inquiries assigned to you.'), { statusCode: 403 });
    }
  }

  // Read inquiries with role/ownership restrictions and return the inbox items and response summary.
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

  // Read exportable inquiry rows and stream a CSV response; route middleware restricts this action to Admins.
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

  // Return active staff eligible for assignment without exposing their login credentials.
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

  // Return stored notification previews after checking inquiry ownership; no email is sent.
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

  // Validate the proposed owner and save assignment, audit and notification-preview changes transactionally.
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
      // Keep related data, consent and audit changes in one transaction so a failed step cannot leave a partially completed action.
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

  // Record an assigned Editor's removal request after origin, role and ownership checks.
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

  // Return pending removal requests for the requested inquiry to authorized staff.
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

  // Lock the inquiry and save a removal-request decision and audit entry in one transaction.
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

  // Verify origin and ownership, then save the response timestamp and its audit record atomically.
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

  // List role-filtered inquiries and response counts through the authenticated inbox handler.
  router.get('/staff/inquiries', access.read, listInquiries);
  // Require the Admin export capability before returning escaped inquiry CSV.
  router.get('/staff/inquiries-export', access.export, exportInquiries);
  // Return active staff who can own inquiries, using the assignment capability gate.
  router.get('/staff/assignable-staff', access.assign, listAssignableStaff);
  // Return permitted local notification previews for this inquiry without sending email.
  router.get('/staff/inquiries/:id/notifications', access.manage, recordId(), listNotificationPreviews);
  // Require assignment permission and update the owner with an audit entry and local notification preview.
  router.post('/staff/inquiries/:id/assign', access.assign, recordId(), express.json({ limit: '4kb' }), assignInquiry);
  // Let an assigned Editor request removal while leaving the actual decision to an Admin.
  router.post('/staff/inquiries/:id/removal-request', access.requestRemoval, recordId(), express.json({ limit: '4kb' }), requestRemoval);
  // List pending removal requests behind the assignment/Admin access gate.
  router.get('/staff/inquiries/:id/removal-requests', access.assign, recordId(), listRemovalRequests);
  // Save an Admin decision on the specified pending removal request.
  router.post('/staff/inquiries/:id/removal-requests/:requestId/decline', access.assign, recordId(), recordId('requestId'), declineRemoval);
  // Mark a permitted inquiry as responded after ownership and origin validation.
  router.patch('/staff/inquiries/:id', access.manage, recordId(), express.json({ limit: '4kb' }), markResponded);
  return router;
};
