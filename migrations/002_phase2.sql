SET search_path TO slotin, pg_catalog;

ALTER TABLE profiles ADD COLUMN full_name text;
UPDATE profiles SET full_name=name;
ALTER TABLE cities ADD COLUMN state text NOT NULL DEFAULT 'Kerala';
ALTER TABLE sports_categories ADD COLUMN description text NOT NULL DEFAULT '';
ALTER TABLE venues ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN latitude numeric(9,6) CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN longitude numeric(9,6) CHECK (longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT venue_coordinates_pair CHECK ((latitude IS NULL) = (longitude IS NULL));
ALTER TABLE user_roles ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE user_preferences ADD COLUMN preferred_localities text[] NOT NULL DEFAULT '{}';
ALTER TABLE match_participants ADD COLUMN status text NOT NULL DEFAULT 'confirmed'
  CHECK (status IN ('confirmed','left')),
  ADD COLUMN left_at timestamptz,
  ADD CONSTRAINT participant_left_at CHECK ((status='left')=(left_at IS NOT NULL));
CREATE INDEX match_participants_confirmed ON match_participants(match_id,user_id) WHERE status='confirmed';
ALTER TABLE match_waitlists ADD COLUMN alerted_at timestamptz;
ALTER TABLE sessions ADD COLUMN revoked_at timestamptz;
ALTER TABLE notifications ADD COLUMN kind text NOT NULL DEFAULT 'general', ADD COLUMN reference_id text, ADD COLUMN dismissed_at timestamptz;
ALTER TABLE admin_activity_logs ADD COLUMN detail text;

CREATE TABLE media_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp')),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 16 AND 800000),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE media_uploads ENABLE ROW LEVEL SECURITY;

CREATE TABLE oauth_identities (
  provider text NOT NULL CHECK (provider='google'),
  subject text NOT NULL,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(provider,subject), UNIQUE(provider,user_id)
);
ALTER TABLE oauth_identities ENABLE ROW LEVEL SECURITY;

-- The private SQL schema is accessed only by the owning service connection.
-- Realtime topics contain invalidation signals only and are filtered by the API.
CREATE FUNCTION notify_catalog_change() RETURNS trigger LANGUAGE plpgsql
SET search_path TO slotin, pg_catalog AS $$
BEGIN
  PERFORM pg_notify('slotin_changes','catalog');
  PERFORM pg_notify('slotin_changes','admin');
  RETURN NULL;
END $$;

CREATE FUNCTION notify_record_change() RETURNS trigger LANGUAGE plpgsql
SET search_path TO slotin, pg_catalog AS $$
DECLARE
  changed jsonb := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  match_public boolean;
BEGIN
  IF TG_TABLE_NAME='matches' THEN
    IF (TG_OP<>'DELETE' AND NEW.published_at IS NOT NULL AND NEW.status IN ('approved','cancelled','completed'))
      OR (TG_OP<>'INSERT' AND OLD.published_at IS NOT NULL AND OLD.status IN ('approved','cancelled','completed')) THEN
      PERFORM pg_notify('slotin_changes','catalog');
    END IF;
    IF changed->>'host_id' IS NOT NULL THEN
      PERFORM pg_notify('slotin_changes','user:' || (changed->>'host_id'));
    END IF;
    PERFORM pg_notify('slotin_changes','admin');
  ELSIF TG_TABLE_NAME='profiles' THEN
    IF TG_OP<>'UPDATE' OR OLD.suspended IS DISTINCT FROM NEW.suspended
      OR OLD.verified IS DISTINCT FROM NEW.verified THEN
      PERFORM pg_notify('slotin_changes','admin');
    END IF;
    IF TG_OP='UPDATE' AND (OLD.suspended IS DISTINCT FROM NEW.suspended OR OLD.verified IS DISTINCT FROM NEW.verified) THEN
      PERFORM pg_notify('slotin_changes','session:' || (changed->>'id'));
    END IF;
  ELSE
    IF changed->>'user_id' IS NOT NULL THEN
      PERFORM pg_notify('slotin_changes','user:' || (changed->>'user_id'));
    END IF;
    IF TG_TABLE_NAME='match_participants' THEN
      SELECT published_at IS NOT NULL AND status IN ('approved','cancelled','completed')
      INTO match_public FROM matches WHERE id=changed->>'match_id';
      IF match_public THEN PERFORM pg_notify('slotin_changes','catalog'); END IF;
      PERFORM pg_notify('slotin_changes','admin');
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER matches_live AFTER INSERT OR UPDATE OR DELETE ON matches FOR EACH ROW EXECUTE FUNCTION notify_record_change();
CREATE TRIGGER participants_live AFTER INSERT OR UPDATE OR DELETE ON match_participants FOR EACH ROW EXECUTE FUNCTION notify_record_change();
CREATE TRIGGER profiles_live AFTER INSERT OR UPDATE OR DELETE ON profiles FOR EACH ROW EXECUTE FUNCTION notify_record_change();
CREATE TRIGGER rewards_live AFTER INSERT OR UPDATE OR DELETE ON notifications FOR EACH ROW EXECUTE FUNCTION notify_record_change();
CREATE TRIGGER waiting_live AFTER INSERT OR UPDATE OR DELETE ON match_waitlists FOR EACH ROW EXECUTE FUNCTION notify_record_change();
CREATE TRIGGER saved_live AFTER INSERT OR DELETE ON saved_matches FOR EACH ROW EXECUTE FUNCTION notify_record_change();
CREATE TRIGGER favourites_live AFTER INSERT OR DELETE ON favourite_venues FOR EACH ROW EXECUTE FUNCTION notify_record_change();
CREATE TRIGGER venues_live AFTER INSERT OR UPDATE OR DELETE ON venues FOR EACH STATEMENT EXECUTE FUNCTION notify_catalog_change();
CREATE TRIGGER categories_live AFTER INSERT OR UPDATE OR DELETE ON sports_categories FOR EACH STATEMENT EXECUTE FUNCTION notify_catalog_change();
CREATE TRIGGER cities_live AFTER INSERT OR UPDATE OR DELETE ON cities FOR EACH STATEMENT EXECUTE FUNCTION notify_catalog_change();
CREATE TRIGGER announcements_live AFTER INSERT OR UPDATE OR DELETE ON announcements FOR EACH STATEMENT EXECUTE FUNCTION notify_catalog_change();
