const { sendError, databaseError, recordId } = require('./api-errors');
// Admin-only staff records. Existing references prevent destructive account deletion.
const { randomUUID } = require('node:crypto');
const { hashPassword } = require('./staff-passwords');
const { normalizeRole } = require('./local-permissions');
const validation = require('./validation');

function validate(body, creating) {
  const fields = {};
  const values = body || {};
  if (!validation.text(values.firstName, 100, true)) fields.firstName = 'Enter a first name (maximum 100 characters).';
  if (!validation.text(values.lastName, 100)) fields.lastName = 'Use at most 100 characters.';
  if (!validation.email(values.email)) fields.email = 'Enter a valid email address.';
  if (!['Admin', 'Editor', 'Viewer'].includes(values.role)) fields.role = 'Choose Admin, Editor, or Viewer.';
  if (typeof values.active !== 'boolean') fields.active = 'Choose whether staff access is active.';
  if (typeof values.password !== 'string' || ((creating || values.password !== '') && (values.password.length < 12 || values.password.length > 128))) fields.password = 'Use a password between 12 and 128 characters.';
  return fields;
}

module.exports = function staffManagement(express, pool, requireAdmin, sameOrigin, invalidateSessions) {
  const router = express.Router();

  async function lockStaffChanges(client, req) {
    // Serialize account changes and recheck the actor after waiting for the lock.
    await client.query('LOCK TABLE srca_demo.staff IN SHARE ROW EXCLUSIVE MODE');
    const result = await client.query(`
      SELECT staff_role, staff_access_active FROM srca_demo.staff WHERE staff_id=$1
    `, [req.localStaff.staff_id]);
    const actor = result.rows[0];
    if (!actor?.staff_access_active || normalizeRole(actor.staff_role) !== 'Admin') {
      throw Object.assign(new Error('Active Admin access is required.'), { statusCode: 403 });
    }
  }
  router.use('/staff/users', requireAdmin);
  router.use('/staff/users/:id', recordId());
  router.use('/staff/users', (req, res, next) => {
    if (req.method !== 'GET' && !sameOrigin(req, req.headers.origin)) {
      return sendError(res, 403, 'Request origin could not be verified.');
    }
    next();
  });
  router.use('/staff/users', express.json({ limit: '8kb' }));

  router.get('/staff/users', async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT staff_id AS id, staff_first_name AS "firstName", staff_last_name AS "lastName",
          staff_email AS email, staff_role AS role, staff_access_active AS active
        FROM srca_demo.staff ORDER BY staff_first_name, staff_last_name, staff_id
      `);
      res.set('Cache-Control', 'no-store').json({ items: result.rows.map(row => ({
        ...row, lastName: row.lastName || '', email: row.email || '', role: normalizeRole(row.role) || '',
      })) });
    } catch { sendError(res, 503, 'Staff records are unavailable.'); }
  });

  async function save(req, res) {
    const creating = req.method === 'POST';
    const fields = validate(req.body, creating);
    if (Object.keys(fields).length) return sendError(res, 400, 'Please correct the highlighted staff details.', fields);
    const body = req.body;
    const email = body.email.trim().toLowerCase();
    let client;
    try {
      const password = body.password ? await hashPassword(body.password) : null;
      client = await pool.connect();
      await client.query('BEGIN');
      await lockStaffChanges(client, req);
      let id = req.params.id;
      if (!creating) {
        const current = (await client.query('SELECT * FROM srca_demo.staff WHERE staff_id=$1 FOR UPDATE', [id])).rows[0];
        if (!current) { await client.query('ROLLBACK'); return sendError(res, 404, 'Staff record not found.'); }
        if (id === req.localStaff.staff_id && (body.role !== 'Admin' || !body.active)) {
          await client.query('ROLLBACK'); return sendError(res, 409, 'You cannot remove your own Admin access.');
        }
        if (normalizeRole(current.staff_role) === 'Admin' && current.staff_access_active && (body.role !== 'Admin' || !body.active)) {
          const admins = await client.query("SELECT count(*)::int AS total FROM srca_demo.staff WHERE lower(trim(staff_role))='admin' AND staff_access_active=true");
          if (admins.rows[0].total <= 1) { await client.query('ROLLBACK'); return sendError(res, 409, 'Keep at least one active Admin.'); }
        }
        if (email !== (current.staff_email || '').trim().toLowerCase() && !password) {
          const login = await client.query('SELECT staff_id FROM srca_demo.staff_login_credentials WHERE staff_id=$1', [id]);
          if (!login.rowCount) { await client.query('ROLLBACK'); return sendError(res, 400, 'Set a password when changing the email of a legacy login.', { password: 'Enter a new password for this login.' }); }
        }
        await client.query(`
          UPDATE srca_demo.staff SET staff_first_name=$2, staff_last_name=$3,
            staff_email=$4, staff_role=$5, staff_access_active=$6 WHERE staff_id=$1
        `, [id, body.firstName.trim(), body.lastName.trim(), email, body.role, body.active]);
      } else {
        const added = await client.query(`
          INSERT INTO srca_demo.staff (staff_first_name,staff_last_name,staff_email,staff_role,staff_access_active)
          VALUES ($1,$2,$3,$4,$5) RETURNING staff_id
        `, [body.firstName.trim(), body.lastName.trim(), email, body.role, body.active]);
        id = added.rows[0].staff_id;
      }
      if (password) await client.query(`
        INSERT INTO srca_demo.staff_login_credentials (staff_id,password_salt,password_hash)
        VALUES ($1,$2,$3) ON CONFLICT (staff_id) DO UPDATE
        SET password_salt=$2,password_hash=$3,password_changed_at=now()
      `, [id, password.salt, password.hash]);
      // The details say only that a password was set; the password itself is never logged.
      await client.query(`
        INSERT INTO srca_demo.audit_log (audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at,details)
        VALUES ($1,$2,$3,'staff',$4,now(),$5)
      `, [randomUUID(), req.localStaff.staff_id, creating ? 'staff_created' : 'staff_updated', id, JSON.stringify({ passwordSet: Boolean(password) })]);
      await client.query('COMMIT');
      if (!creating) invalidateSessions(id);
      res.status(creating ? 201 : 200).json({ id, sessionChanged: !creating && id === req.localStaff.staff_id });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      return databaseError(res, error, 'Staff changes could not be saved. Please try again.');
    } finally { if (client) client.release(); }
  }
  router.post('/staff/users', save);
  router.patch('/staff/users/:id', save);

  router.delete('/staff/users/:id', async (req, res) => {
    if (req.params.id === req.localStaff.staff_id) return sendError(res, 409, 'You cannot delete your own account.');
    let client;
    try {
      client = await pool.connect(); await client.query('BEGIN');
      await lockStaffChanges(client, req);
      const current = (await client.query('SELECT staff_role,staff_access_active FROM srca_demo.staff WHERE staff_id=$1 FOR UPDATE', [req.params.id])).rows[0];
      if (!current) { await client.query('ROLLBACK'); return sendError(res, 404, 'Staff record not found.'); }
      if (normalizeRole(current.staff_role) === 'Admin' && current.staff_access_active) {
        const count = await client.query("SELECT count(*)::int AS total FROM srca_demo.staff WHERE lower(trim(staff_role))='admin' AND staff_access_active=true");
        if (count.rows[0].total <= 1) { await client.query('ROLLBACK'); return sendError(res, 409, 'Keep at least one active Admin.'); }
      }
      await client.query('DELETE FROM srca_demo.staff WHERE staff_id=$1', [req.params.id]);
      await client.query(`INSERT INTO srca_demo.audit_log (audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at)
        VALUES ($1,$2,'staff_deleted','staff',$3,now())`, [randomUUID(), req.localStaff.staff_id, req.params.id]);
      await client.query('COMMIT'); invalidateSessions(req.params.id);
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      if (error.code === '23503') return sendError(res, 409, 'This staff member is referenced by existing records. Deactivate their access instead.');
      return databaseError(res, error, 'Staff record could not be deleted. Please try again.');
    } finally { if (client) client.release(); }
  });

  router.use('/staff/access-requests', requireAdmin);
  router.use('/staff/access-requests', (req, res, next) => {
    if (req.method !== 'GET' && !sameOrigin(req, req.headers.origin)) {
      return sendError(res, 403, 'Request origin could not be verified.');
    }
    next();
  });
  router.use('/staff/access-requests', express.json({ limit: '4kb' }));
  router.get('/staff/access-requests', async (_req, res) => {
    try {
      const result = await pool.query(`
        SELECT request_id AS id, first_name AS "firstName", last_name AS "lastName",
          staff_email AS email, auth_provider AS provider, requested_at AS "requestedAt"
        FROM srca_demo.staff_access_request WHERE status='pending'
        ORDER BY requested_at, request_id
      `);
      res.set('Cache-Control', 'no-store').json({ items: result.rows });
    } catch { sendError(res, 503, 'Staff account requests are unavailable.'); }
  });
  router.use('/staff/access-requests/:id', recordId());

  router.post('/staff/access-requests/:id/approve', async (req, res) => {
    if (!['Admin', 'Editor', 'Viewer'].includes(req.body?.role)) {
      return sendError(res, 400, 'Choose a staff role.');
    }
    let client;
    try {
      client = await pool.connect(); await client.query('BEGIN');
      await lockStaffChanges(client, req);
      const pending = (await client.query(`
        SELECT * FROM srca_demo.staff_access_request
        WHERE request_id=$1 AND status='pending' FOR UPDATE
      `, [req.params.id])).rows[0];
      if (!pending) { await client.query('ROLLBACK'); return sendError(res, 404, 'Pending account request not found.'); }
      const added = await client.query(`
        INSERT INTO srca_demo.staff
          (staff_first_name,staff_last_name,staff_email,staff_role,staff_access_active)
        VALUES ($1,$2,$3,$4,true) RETURNING staff_id
      `, [pending.first_name, pending.last_name, pending.staff_email, req.body.role]);
      const staffId = added.rows[0].staff_id;
      if (pending.auth_provider === 'Password') {
        await client.query(`
          INSERT INTO srca_demo.staff_login_credentials (staff_id,password_salt,password_hash)
          VALUES ($1,$2,$3)
        `, [staffId, pending.password_salt, pending.password_hash]);
      }
      await client.query(`
        UPDATE srca_demo.staff_access_request SET status='approved', reviewed_at=now(),
          reviewed_by=$2, created_staff_id=$3, password_salt=NULL, password_hash=NULL
        WHERE request_id=$1
      `, [req.params.id, req.localStaff.staff_id, staffId]);
      await client.query(`
        INSERT INTO srca_demo.audit_log (audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at,details)
        VALUES ($1,$2,'staff_access_request_approved','staff_access_request',$3,now(),$4)
      `, [randomUUID(), req.localStaff.staff_id, req.params.id, JSON.stringify({ staffId, role: req.body.role })]);
      await client.query('COMMIT');
      res.status(200).json({ id: staffId });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      return databaseError(res, error, 'Account request could not be approved. Refresh the request and try again.');
    } finally { if (client) client.release(); }
  });

  router.post('/staff/access-requests/:id/reject', async (req, res) => {
    let client;
    try {
      client = await pool.connect(); await client.query('BEGIN');
      await lockStaffChanges(client, req);
      const result = await client.query(`
        UPDATE srca_demo.staff_access_request SET status='rejected', reviewed_at=now(),
          reviewed_by=$2, password_salt=NULL, password_hash=NULL
        WHERE request_id=$1 AND status='pending' RETURNING request_id
      `, [req.params.id, req.localStaff.staff_id]);
      if (!result.rowCount) { await client.query('ROLLBACK'); return sendError(res, 404, 'Pending account request not found.'); }
      await client.query(`
        INSERT INTO srca_demo.audit_log (audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at)
        VALUES ($1,$2,'staff_access_request_rejected','staff_access_request',$3,now())
      `, [randomUUID(), req.localStaff.staff_id, req.params.id]);
      await client.query('COMMIT');
      res.status(200).json({ rejected: true });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      if (error.statusCode) return sendError(res, error.statusCode, error.message);
      return databaseError(res, error, 'Account request could not be rejected. Refresh the request and try again.');
    } finally { if (client) client.release(); }
  });
  return router;
};
