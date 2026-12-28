SET search_path TO slotin,pg_catalog;

CREATE FUNCTION venue_identity(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT
AS $$ SELECT regexp_replace(lower(value), '[[:space:][:punct:]]', '', 'g') $$;

ALTER TABLE venues ALTER COLUMN rate DROP NOT NULL,
  ALTER COLUMN opening DROP NOT NULL, ALTER COLUMN closing DROP NOT NULL, ADD COLUMN website text;
CREATE INDEX venues_place_identity ON venues(google_place_id) WHERE google_place_id IS NOT NULL;
CREATE INDEX venues_address_identity ON venues(city_id,venue_identity(name),venue_identity(address));

-- Serialize catalog and request identity writes, including direct venue edits.
-- Historical duplicates can retain their identity without blocking unrelated edits.
CREATE FUNCTION lock_venue_catalog() RETURNS trigger LANGUAGE plpgsql SET search_path TO slotin,pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(137933);
  RETURN NULL;
END $$;
CREATE TRIGGER venue_catalog_write_lock BEFORE INSERT OR UPDATE OR DELETE ON venues
  FOR EACH STATEMENT EXECUTE FUNCTION lock_venue_catalog();

CREATE FUNCTION enforce_venue_identity() RETURNS trigger LANGUAGE plpgsql SET search_path TO slotin,pg_catalog AS $$
DECLARE prior venues%ROWTYPE;
BEGIN
  IF TG_OP='UPDATE' THEN
    prior := OLD;
  ELSE
    SELECT * INTO prior FROM venues WHERE id=NEW.id;
  END IF;
  IF NEW.google_place_id IS NOT NULL AND NEW.google_place_id IS DISTINCT FROM prior.google_place_id
      AND EXISTS (SELECT 1 FROM venues v WHERE v.id<>NEW.id AND v.google_place_id=NEW.google_place_id) THEN
    RAISE EXCEPTION 'Duplicate Google Place ID' USING ERRCODE='23505';
  END IF;
  IF (NEW.city_id,venue_identity(NEW.name),venue_identity(NEW.address))
      IS DISTINCT FROM (prior.city_id,venue_identity(prior.name),venue_identity(prior.address))
      AND EXISTS (SELECT 1 FROM venues v WHERE v.id<>NEW.id AND v.city_id=NEW.city_id
        AND venue_identity(v.name)=venue_identity(NEW.name) AND venue_identity(v.address)=venue_identity(NEW.address)) THEN
    RAISE EXCEPTION 'Duplicate venue address identity' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER venue_unique_identity BEFORE INSERT OR UPDATE OF google_place_id,city_id,name,address ON venues
  FOR EACH ROW EXECUTE FUNCTION enforce_venue_identity();

CREATE TABLE venue_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  name text NOT NULL, city_id text NOT NULL REFERENCES cities(id), locality text NOT NULL, address text NOT NULL,
  google_place_id text, latitude numeric, longitude numeric,
  description text NOT NULL, rate integer CHECK(rate>=0), opening text, closing text,
  amenities text NOT NULL DEFAULT '', website text, notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','changes_requested')),
  reviewed_by uuid REFERENCES profiles(id) ON DELETE SET NULL, reason text, reviewed_at timestamptz,
  approved_venue_id text REFERENCES venues(id),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status='approved')=(approved_venue_id IS NOT NULL)),
  CHECK ((latitude IS NULL)=(longitude IS NULL) AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);
CREATE UNIQUE INDEX venue_requests_open_place ON venue_requests(google_place_id)
  WHERE google_place_id IS NOT NULL AND status IN ('pending','changes_requested');
CREATE UNIQUE INDEX venue_requests_open_address ON venue_requests(city_id,venue_identity(name),venue_identity(address))
  WHERE status IN ('pending','changes_requested');
CREATE INDEX venue_requests_owner ON venue_requests(requester_id,created_at DESC);
CREATE INDEX venue_requests_queue ON venue_requests(status,created_at DESC);

CREATE TABLE venue_request_sports (
  request_id uuid REFERENCES venue_requests(id) ON DELETE CASCADE,
  sport_id text REFERENCES sports_categories(id),
  PRIMARY KEY(request_id,sport_id)
);
CREATE TABLE venue_match_drafts (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES venue_requests(id),
  edit_match_id text REFERENCES matches(id) ON DELETE CASCADE,
  data jsonb NOT NULL CHECK(jsonb_typeof(data)='object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX venue_match_drafts_owner ON venue_match_drafts(owner_id,updated_at DESC);
CREATE INDEX venue_match_drafts_request ON venue_match_drafts(request_id);

-- SlotIn authorizes its sessions in Express using the private database connection.
-- Direct API roles have no access, including through Supabase's Data API.
ALTER TABLE venue_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_request_sports ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_match_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY venue_requests_private ON venue_requests AS RESTRICTIVE USING (false);
CREATE POLICY venue_request_sports_private ON venue_request_sports AS RESTRICTIVE USING (false);
CREATE POLICY venue_match_drafts_private ON venue_match_drafts AS RESTRICTIVE USING (false);
REVOKE ALL ON venue_requests,venue_request_sports,venue_match_drafts FROM PUBLIC;
