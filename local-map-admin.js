// Map administration: straightforward project and business details, a generalized location,
// and an explicit "show on the public map" switch. Nothing is public until an editor turns
// visibility on, and the public feed (/public/impact) re-checks every field.
const { randomUUID } = require('node:crypto');
const { sendError, databaseError } = require('./api-errors');

// Solomon Islands bounds; coordinates are rounded to 2 decimals (about 1 km) so a precise
// village, home or station location is never published.
const BOUNDS = { south: -12.3, north: -6.1, west: 155.2, east: 167.8 };
const KINDS = {
  project: { table: 'project', key: 'project_id', name: 'project_name' },
  business: { table: 'business', key: 'map_business_id', name: 'map_business_name' },
};

function validate(kind, body) {
  const problems = {};
  const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
  if (!text(body.name, 200)) problems.name = 'Enter a name (up to 200 characters).';
  if (typeof body.summary !== 'string' || body.summary.length > 2000) problems.summary = 'Keep the public description under 2000 characters.';
  if (typeof body.visible !== 'boolean') problems.visible = 'Choose whether to show this on the public map.';
  const hasLocation = body.locationName || body.latitude !== null && body.latitude !== undefined && body.latitude !== '' || body.longitude !== null && body.longitude !== undefined && body.longitude !== '';
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (hasLocation || body.visible) {
    if (!text(body.locationName, 120)) problems.locationName = 'Enter a general place name, such as an island or province.';
    if (!Number.isFinite(latitude) || latitude < BOUNDS.south || latitude > BOUNDS.north) problems.latitude = 'Enter a latitude inside the Solomon Islands (about -12.3 to -6.1).';
    if (!Number.isFinite(longitude) || longitude < BOUNDS.west || longitude > BOUNDS.east) problems.longitude = 'Enter a longitude inside the Solomon Islands (about 155.2 to 167.8).';
  }
  if (body.visible && (typeof body.summary !== 'string' || !body.summary.trim())) problems.summary = 'Add a public description before showing this on the map.';
  return { problems, location: hasLocation || body.visible ? { name: body.locationName?.trim(), latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100 } : null };
}

module.exports = function localMapAdmin(express, pool, requireStaff, sameOrigin, permissions = {}) {
  const router = express.Router();
  const canRead = permissions.read || requireStaff;
  const canPublish = permissions.publish || requireStaff;

  router.get('/staff/map-entries', canRead, async (_req, res) => {
    try {
      const projects = await pool.query(`SELECT project_id AS id, project_name AS name, coalesce(project_summary,'') AS summary,
          project_publication_status AS status, map_location_name AS "locationName", map_latitude AS latitude, map_longitude AS longitude,
          coalesce(map_visible,false) AS visible FROM srca_demo.project ORDER BY project_name`);
      const businesses = await pool.query(`SELECT b.map_business_id AS id, b.map_business_name AS name,
          coalesce((SELECT coalesce(c.content_draft_text, c.content_live_text) FROM srca_demo.content c WHERE c.content_id = 'business-profile-' || b.map_business_id), '') AS summary,
          b.map_location_name AS "locationName", b.map_latitude AS latitude, b.map_longitude AS longitude, b.map_visible AS visible
          FROM srca_demo.business b ORDER BY b.map_business_name`);
      const shape = (kind) => (row) => ({ kind, ...row, latitude: row.latitude === null ? null : Number(row.latitude), longitude: row.longitude === null ? null : Number(row.longitude) });
      res.set('Cache-Control', 'no-store').json({ items: [...projects.rows.map(shape('project')), ...businesses.rows.map(shape('business'))] });
    } catch (error) { databaseError(res, error, 'Map entries could not be loaded.'); }
  });

  router.patch('/staff/map-entries/:kind/:id', canPublish, express.json({ limit: '8kb' }), async (req, res) => {
    if (!sameOrigin(req, req.headers.origin)) return sendError(res, 403, 'Request origin could not be verified.');
    const spec = KINDS[req.params.kind];
    if (!spec || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(req.params.id)) return sendError(res, 404, 'Not found.');
    const { problems, location } = validate(req.params.kind, req.body || {});
    if (Object.keys(problems).length) return sendError(res, 400, 'Please correct the highlighted details.', problems);
    const body = req.body;
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const found = await client.query(`SELECT 1 FROM srca_demo.${spec.table} WHERE ${spec.key} = $1 FOR UPDATE`, [req.params.id]);
      if (!found.rowCount) { await client.query('ROLLBACK'); return sendError(res, 404, 'Not found.'); }
      if (req.params.kind === 'project') {
        // Showing a project on the map also publishes its public description (explicit choice by the editor).
        await client.query(
          `UPDATE srca_demo.project SET project_name = $2, project_summary = $3, map_location_name = $4, map_latitude = $5, map_longitude = $6,
             map_visible = $7, project_publication_status = CASE WHEN $7 THEN 'published' ELSE project_publication_status END
           WHERE project_id = $1`,
          [req.params.id, body.name.trim(), body.summary.trim(), location?.name ?? null, location?.latitude ?? null, location?.longitude ?? null, body.visible]);
      } else {
        await client.query(
          `UPDATE srca_demo.business SET map_business_name = $2, map_location_name = $3, map_latitude = $4, map_longitude = $5, map_visible = $6
           WHERE map_business_id = $1`,
          [req.params.id, body.name.trim(), location?.name ?? null, location?.latitude ?? null, location?.longitude ?? null, body.visible]);
        // The business description is a profile text row: kept as a private draft, and published only when shown on the map.
        await client.query(
          `INSERT INTO srca_demo.content (content_id, content_type, content_title, content_business_id, content_draft_text, content_draft_saved_by_staff_id,
             content_draft_saved_at, content_live_text, content_publication_state, content_published_at, content_published_by_staff_id)
           VALUES ($1, 'text', $2, $3, $4, $5, now(), CASE WHEN $6 THEN $4 END, CASE WHEN $6 THEN 'published' ELSE 'draft' END, CASE WHEN $6 THEN now() END, CASE WHEN $6 THEN $5 END)
           ON CONFLICT (content_id) DO UPDATE SET content_draft_text = EXCLUDED.content_draft_text, content_draft_saved_by_staff_id = EXCLUDED.content_draft_saved_by_staff_id,
             content_draft_saved_at = now(),
             content_live_text = CASE WHEN $6 THEN EXCLUDED.content_draft_text ELSE srca_demo.content.content_live_text END,
             content_publication_state = CASE WHEN $6 THEN 'published' ELSE srca_demo.content.content_publication_state END,
             content_published_at = CASE WHEN $6 THEN now() ELSE srca_demo.content.content_published_at END,
             content_published_by_staff_id = CASE WHEN $6 THEN EXCLUDED.content_draft_saved_by_staff_id ELSE srca_demo.content.content_published_by_staff_id END,
             content_withdrawn_at = CASE WHEN $6 THEN NULL ELSE srca_demo.content.content_withdrawn_at END`,
          ['business-profile-' + req.params.id, body.name.trim() + ' profile', req.params.id, body.summary.trim(), req.localStaff.staff_id, body.visible]);
      }
      await client.query(
        `INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at)
         VALUES ($1, $2, $3, $4, $5, now())`,
        [randomUUID(), req.localStaff.staff_id, body.visible ? 'map_entry_shown' : 'map_entry_saved_hidden', req.params.kind, req.params.id]);
      await client.query('COMMIT');
      res.status(204).end();
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Map admin:', error.code || 'DATABASE_ERROR');
      databaseError(res, error, 'The map entry could not be saved.');
    } finally { client?.release(); }
  });
  return router;
};
