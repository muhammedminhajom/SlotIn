SET search_path TO slotin,pg_catalog;

ALTER TABLE venues ADD COLUMN google_place_id text,
  ADD COLUMN google_coordinates_expires_at timestamptz,
  ADD CONSTRAINT venue_google_coordinates CHECK (google_coordinates_expires_at IS NULL OR (google_place_id IS NOT NULL AND latitude IS NOT NULL));
CREATE INDEX venue_google_coordinates_expiry_idx ON venues(google_coordinates_expires_at) WHERE google_coordinates_expires_at IS NOT NULL;
