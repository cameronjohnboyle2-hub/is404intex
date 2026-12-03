-- Store the actual (already resized and metadata-stripped) image bytes in PostgreSQL.
-- Public/staff photos link to the existing photo row; private receipts and site photos link
-- to the existing evidence row. Metadata that already lives on those rows (alt text,
-- consent, publication status) is NOT repeated here: these tables hold only the bytes
-- and what is needed to verify them.
-- Additive and safe to run once on an existing database. Run as the schema owner.
BEGIN;

CREATE TABLE IF NOT EXISTS srca_demo.photo_image (
    photo_id   text PRIMARY KEY REFERENCES srca_demo.photo(photo_id) ON DELETE CASCADE,
    image_bytes bytea NOT NULL,
    mime_type  text NOT NULL CHECK (mime_type = 'image/webp'),
    byte_size  integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 2097152),
    sha256     text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    width_px   integer NOT NULL CHECK (width_px > 0),
    height_px  integer NOT NULL CHECK (height_px > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (byte_size = octet_length(image_bytes))
);

CREATE TABLE IF NOT EXISTS srca_demo.evidence_image (
    evidence_id bigint PRIMARY KEY REFERENCES srca_demo.evidence(evidence_id) ON DELETE CASCADE,
    -- The phone creates this once per attachment, so a retried upload cannot add a second copy.
    client_attachment_id text NOT NULL UNIQUE CHECK (length(client_attachment_id) BETWEEN 8 AND 100),
    image_bytes bytea NOT NULL,
    mime_type  text NOT NULL CHECK (mime_type = 'image/webp'),
    byte_size  integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 2097152),
    sha256     text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    width_px   integer NOT NULL CHECK (width_px > 0),
    height_px  integer NOT NULL CHECK (height_px > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (byte_size = octet_length(image_bytes))
);

ALTER TABLE srca_demo.photo_image ENABLE ROW LEVEL SECURITY;
ALTER TABLE srca_demo.evidence_image ENABLE ROW LEVEL SECURITY;

COMMIT;
