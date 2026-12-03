// One small helper for business audit events. Callers pass the same database client that holds the
// transaction, so a success event is saved with its change and disappears if the change rolls back.
// Never put passwords, tokens, image bytes, whole forms or beneficiary narratives in `details`.
const { randomUUID } = require('node:crypto');

async function writeAudit(db, { actorId = null, action, entityType, entityId, details = null }) {
  await db.query(
    `INSERT INTO srca_demo.audit_log (audit_id, actor_staff_id, action, entity_type, entity_id, occurred_at, details)
     VALUES ($1, $2, $3, $4, $5, clock_timestamp(), $6)`,
    [randomUUID(), actorId, action, entityType, String(entityId), details ? JSON.stringify(details) : null]);
}

module.exports = { writeAudit };
