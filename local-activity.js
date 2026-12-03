// Admin-only, read-only Activity log. It lists recorded business actions and sensitive access;
// it is not a record of every click (ordinary list/dashboard reads are deliberately not logged).
const { sendError, databaseError } = require('./api-errors');
const { normalizeRole } = require('./local-permissions');

const PAGE_SIZE_MAX = 100;

module.exports = (express, pool, requireStaff) => {
  const router = express.Router();

  router.get('/staff/activity', requireStaff, async (req, res) => {
    if (normalizeRole(req.localStaff.staff_role) !== 'Admin') return sendError(res, 403, 'Only an Admin can view the activity log.');
    const { employee, action, from, to } = req.query;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 25));
    const validDay = (value) => value === undefined || value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value);
    if (!validDay(from) || !validDay(to)) return sendError(res, 400, 'Use dates like 2026-12-03.');
    // "unknown" selects events with no verified employee (for example failed sign-ins).
    const filters = `
      WHERE ($1::text IS NULL OR ($1 = 'unknown' AND a.actor_staff_id IS NULL) OR a.actor_staff_id = $1)
        AND ($2::text IS NULL OR a.action = $2)
        AND ($3::date IS NULL OR a.occurred_at >= $3::date)
        AND ($4::date IS NULL OR a.occurred_at < $4::date + 1)`;
    const params = [employee || null, action || null, from || null, to || null];
    try {
      const total = (await pool.query(`SELECT count(*)::int AS n FROM srca_demo.audit_log a ${filters}`, params)).rows[0].n;
      const { rows } = await pool.query(`
        SELECT a.audit_id, a.action, a.entity_type, a.entity_id, a.occurred_at, a.actor_staff_id,
               s.staff_first_name, s.staff_last_name
        FROM srca_demo.audit_log a LEFT JOIN srca_demo.staff s ON s.staff_id = a.actor_staff_id
        ${filters} ORDER BY a.occurred_at DESC, a.audit_id LIMIT $5 OFFSET $6`, [...params, pageSize, (page - 1) * pageSize]);
      const choices = await pool.query(`
        SELECT (SELECT coalesce(json_agg(x ORDER BY x), '[]') FROM (SELECT DISTINCT action AS x FROM srca_demo.audit_log) t) AS actions,
               (SELECT coalesce(json_agg(json_build_object('id', staff_id, 'name', trim(concat(staff_first_name, ' ', staff_last_name))) ORDER BY staff_first_name), '[]') FROM srca_demo.staff) AS staff`);
      res.set('Cache-Control', 'no-store').json({
        total, page, pageSize,
        items: rows.map((row) => ({
          id: row.audit_id, action: row.action, record: `${row.entity_type} ${row.entity_id}`, at: row.occurred_at,
          employeeId: row.actor_staff_id,
          employee: row.actor_staff_id ? (`${row.staff_first_name || ''} ${row.staff_last_name || ''}`.trim() || row.actor_staff_id) : 'Unknown (not signed in)',
          outcome: row.action.endsWith('_failed') ? 'failed' : 'success',
        })),
        actions: choices.rows[0].actions, staff: choices.rows[0].staff,
      });
    } catch (error) { databaseError(res, error, 'The activity log is unavailable.'); }
  });
  return router;
};
