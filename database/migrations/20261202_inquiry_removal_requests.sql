-- This PostgreSQL database migration stores Editor removal requests for Admin decisions while keeping inquiry ownership enforcement in the API.
-- Local-only migration for Editor requests; an Admin retains ownership control.
BEGIN;
-- Stores an Editor request and its Admin decision while retaining the inquiry record and ownership history.
CREATE TABLE IF NOT EXISTS srca_demo.inquiry_removal_request (
  request_id text PRIMARY KEY,
  inquiry_id text NOT NULL REFERENCES srca_demo.inquiry(inquiry_id),
  staff_id text NOT NULL REFERENCES srca_demo.staff(staff_id),
  reason text NOT NULL DEFAULT '',
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resolved','denied')),
  resolved_by_staff_id text REFERENCES srca_demo.staff(staff_id),
  resolved_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS inquiry_removal_pending_unique
  ON srca_demo.inquiry_removal_request (inquiry_id,staff_id) WHERE status='pending';
ALTER TABLE srca_demo.inquiry_removal_request ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON srca_demo.inquiry_removal_request FROM PUBLIC;
COMMIT;
