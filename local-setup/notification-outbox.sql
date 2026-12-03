-- The local inquiry database fixture uses PostgreSQL to persist acknowledgment and assignment previews; these rows are not delivered emails.
-- Local testing only. Preview records do not represent sent emails.
-- Stores local acknowledgment/assignment previews with an explicit preview status, without claiming email delivery.
CREATE TABLE IF NOT EXISTS srca_demo.local_notification_outbox (
  notification_id text PRIMARY KEY,
  inquiry_id text NOT NULL REFERENCES srca_demo.inquiry(inquiry_id),
  kind text NOT NULL CHECK (kind IN ('acknowledgment', 'assignment')),
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivery_status text NOT NULL DEFAULT 'local_preview' CHECK (delivery_status = 'local_preview')
);
