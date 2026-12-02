// Admin-only staff records. Existing references prevent destructive account deletion.
const { randomUUID } = require('node:crypto');
const { hashPassword } = require('./staff-passwords');
const { normalizeRole } = require('./local-permissions');

function validate(body, creating) {
  if (!body || typeof body !== 'object') return 'Enter staff details.';
  if (typeof body.firstName !== 'string' || !body.firstName.trim() || body.firstName.length > 100) return 'First name is required (maximum 100 characters).';
  if (typeof body.lastName !== 'string' || body.lastName.length > 100) return 'Last name must be at most 100 characters.';
  if (typeof body.email !== 'string' || body.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) return 'Enter a valid email address.';
  if (!['Admin', 'Editor', 'Viewer'].includes(body.role)) return 'Choose Admin, Editor, or Viewer.';
  if (typeof body.active !== 'boolean') return 'Choose whether staff access is active.';
  if (typeof body.password !== 'string' || ((creating || body.password !== '') && (body.password.length < 12 || body.password.length > 128))) return 'Use a password between 12 and 128 characters.';
  return null;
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
  router.use('/staff/users', (req, res, next) => {
    if (req.method !== 'GET' && !sameOrigin(req, req.headers.origin)) {
      return res.status(403).json({ error: 'Request origin could not be verified.' });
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
    } catch { res.status(503).json({ error: 'Staff records are unavailable.' }); }
  });

  async function save(req, res) {
    const creating = req.method === 'POST';
    const error = validate(req.body, creating);
    if (error) return res.status(400).json({ error });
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
        if (!current) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Staff record not found.' }); }
        if (id === req.localStaff.staff_id && (body.role !== 'Admin' || !body.active)) {
          await client.query('ROLLBACK'); return res.status(409).json({ error: 'You cannot remove your own Admin access.' });
        }
        if (normalizeRole(current.staff_role) === 'Admin' && current.staff_access_active && (body.role !== 'Admin' || !body.active)) {
          const admins = await client.query("SELECT count(*)::int AS total FROM srca_demo.staff WHERE lower(trim(staff_role))='admin' AND staff_access_active=true");
          if (admins.rows[0].total <= 1) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Keep at least one active Admin.' }); }
        }
        if (email !== (current.staff_email || '').trim().toLowerCase() && !password) {
          const login = await client.query('SELECT staff_id FROM srca_demo.staff_login_credentials WHERE staff_id=$1', [id]);
          if (!login.rowCount) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Set a password when changing the email of a legacy login.' }); }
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
      await client.query(`
        INSERT INTO srca_demo.audit_log (audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at)
        VALUES ($1,$2,$3,'staff',$4,now())
      `, [randomUUID(), req.localStaff.staff_id, creating ? 'staff_created' : 'staff_updated', id]);
      await client.query('COMMIT');
      if (!creating) invalidateSessions(id);
      res.status(creating ? 201 : 200).json({ id, sessionChanged: !creating && id === req.localStaff.staff_id });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      const status = error.statusCode || (error.code === '23505' ? 409 : 503);
      const message = error.statusCode ? error.message : error.code === '23505'
        ? 'A staff record already uses that email address.' : 'Staff changes could not be saved.';
      res.status(status).json({ error: message });
    } finally { if (client) client.release(); }
  }
  router.post('/staff/users', save);
  router.patch('/staff/users/:id', save);

  router.delete('/staff/users/:id', async (req, res) => {
    if (req.params.id === req.localStaff.staff_id) return res.status(409).json({ error: 'You cannot delete your own account.' });
    let client;
    try {
      client = await pool.connect(); await client.query('BEGIN');
      await lockStaffChanges(client, req);
      const current = (await client.query('SELECT staff_role,staff_access_active FROM srca_demo.staff WHERE staff_id=$1 FOR UPDATE', [req.params.id])).rows[0];
      if (!current) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Staff record not found.' }); }
      if (normalizeRole(current.staff_role) === 'Admin' && current.staff_access_active) {
        const count = await client.query("SELECT count(*)::int AS total FROM srca_demo.staff WHERE lower(trim(staff_role))='admin' AND staff_access_active=true");
        if (count.rows[0].total <= 1) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Keep at least one active Admin.' }); }
      }
      await client.query('DELETE FROM srca_demo.staff WHERE staff_id=$1', [req.params.id]);
      await client.query(`INSERT INTO srca_demo.audit_log (audit_id,actor_staff_id,action,entity_type,entity_id,occurred_at)
        VALUES ($1,$2,'staff_deleted','staff',$3,now())`, [randomUUID(), req.localStaff.staff_id, req.params.id]);
      await client.query('COMMIT'); invalidateSessions(req.params.id);
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      const status = error.statusCode || (error.code === '23503' ? 409 : 503);
      const message = error.statusCode ? error.message : error.code === '23503'
        ? 'This staff member is referenced by existing records. Deactivate their access instead.'
        : 'Staff record could not be deleted.';
      res.status(status).json({ error: message });
    } finally { if (client) client.release(); }
  });
  return router;
};
