-- Add explicitly approved, generalized map locations for public business entries.
-- Existing businesses remain hidden until an authorized editor supplies a public
-- label and coarse coordinates and marks the entry visible.
BEGIN;

ALTER TABLE srca_demo.business
  ADD COLUMN IF NOT EXISTS map_location_name text,
  ADD COLUMN IF NOT EXISTS map_latitude numeric(5,2),
  ADD COLUMN IF NOT EXISTS map_longitude numeric(6,2),
  ADD COLUMN IF NOT EXISTS map_visible boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'srca_demo.business'::regclass
      AND conname = 'business_map_location_valid_check'
  ) THEN
    ALTER TABLE srca_demo.business
      ADD CONSTRAINT business_map_location_valid_check CHECK (
        (map_location_name IS NULL AND map_latitude IS NULL AND map_longitude IS NULL)
        OR (
          nullif(trim(map_location_name), '') IS NOT NULL
          AND map_latitude BETWEEN -12.30 AND -6.10
          AND map_longitude BETWEEN 155.20 AND 167.80
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'srca_demo.business'::regclass
      AND conname = 'business_map_visible_requires_location_check'
  ) THEN
    ALTER TABLE srca_demo.business
      ADD CONSTRAINT business_map_visible_requires_location_check CHECK (
        map_visible = false
        OR (
          nullif(trim(map_location_name), '') IS NOT NULL
          AND map_latitude IS NOT NULL
          AND map_longitude IS NOT NULL
        )
      );
  END IF;
END $$;

COMMIT;
