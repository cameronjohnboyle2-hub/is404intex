-- Speeds up the Admin Activity log (newest first, filtered by employee/action/date). No data changes.
CREATE INDEX IF NOT EXISTS audit_log_occurred_idx ON srca_demo.audit_log (occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON srca_demo.audit_log (actor_staff_id, occurred_at DESC);
