// IS 403: Gate authorized capture requests on live PostgreSQL schema, RLS, policies, and ACL readiness.
module.exports = function createCaptureReadiness(pool, enabled = true) {
  // Off means no middleware and no schema/catalog query is created for capture.
  if (enabled !== true) return null;
  return async function requireCaptureReadiness(_req, res, next) {
    try {
      const result = await pool.query(`
        SELECT count(*)::int AS ready
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'srca_demo'
          AND c.relname = ANY($1::text[])
          AND c.relrowsecurity
          AND has_table_privilege(current_user, c.oid, 'SELECT')
          AND has_table_privilege(current_user, c.oid, 'INSERT')
          AND has_table_privilege(current_user, c.oid, 'UPDATE')
          AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polcmd = 'r' AND (0::oid = ANY(p.polroles) OR (SELECT oid FROM pg_roles WHERE rolname = current_user) = ANY(p.polroles)))
          AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polcmd = 'a' AND (0::oid = ANY(p.polroles) OR (SELECT oid FROM pg_roles WHERE rolname = current_user) = ANY(p.polroles)))
          AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polcmd = 'w' AND (0::oid = ANY(p.polroles) OR (SELECT oid FROM pg_roles WHERE rolname = current_user) = ANY(p.polroles)))
      `, [['capture_template', 'capture_template_version', 'capture_record', 'capture_metric']]);
      if (result.rows[0]?.ready !== 4) return unavailable(res);
      return next();
    } catch {
      return unavailable(res);
    }
  };
};

function unavailable(res) {
  return res.status(503).set('Cache-Control', 'no-store').json({
    error: 'The capture database is unavailable or needs setup.',
    code: 'CAPTURE_UNAVAILABLE',
  });
}
