-- The local media database fixture uses PostgreSQL to associate reviewer identity and a consent fingerprint with fictional story/photo review state.
-- Local fictional-media testing only. This is not the production consent schema.
-- Records the staff reviewer and consent fingerprint so changed permission cannot reuse an obsolete review.
CREATE TABLE IF NOT EXISTS srca_demo.local_media_review (
  media_kind text NOT NULL CHECK (media_kind IN ('story','photo')),
  media_id text NOT NULL,
  reviewed_by_staff_id text NOT NULL REFERENCES srca_demo.staff(staff_id),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  consent_fingerprint text,
  PRIMARY KEY (media_kind, media_id)
);
ALTER TABLE srca_demo.local_media_review ADD COLUMN IF NOT EXISTS consent_fingerprint text;
