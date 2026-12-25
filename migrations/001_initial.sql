CREATE SCHEMA IF NOT EXISTS slotin;
SET search_path TO slotin, pg_catalog;

CREATE TABLE cities (
  id text PRIMARY KEY, name text NOT NULL UNIQUE, localities text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sports_categories (
  id text PRIMARY KEY, name text NOT NULL UNIQUE, icon text NOT NULL DEFAULT 'activity',
  image text NOT NULL DEFAULT '/media/football.webp', default_slots integer NOT NULL CHECK (default_slots BETWEEN 2 AND 100),
  levels text[] NOT NULL DEFAULT ARRAY['Beginner','Intermediate','Advanced','Casual'],
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, password_hash text,
  name text NOT NULL, phone text, city_id text REFERENCES cities(id), locality text NOT NULL DEFAULT '',
  avatar text, bio text NOT NULL DEFAULT '', newcomer boolean NOT NULL DEFAULT false,
  onboarded boolean NOT NULL DEFAULT false, verified boolean NOT NULL DEFAULT false,
  public_profile boolean NOT NULL DEFAULT false, suspended boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE user_roles (
  user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','moderator','support','super_admin')) DEFAULT 'user'
);
CREATE TABLE user_sports (
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE, sport_id text REFERENCES sports_categories(id),
  level text NOT NULL, PRIMARY KEY(user_id,sport_id)
);
CREATE TABLE user_preferences (
  user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, availability text[] NOT NULL DEFAULT '{}',
  notifications boolean NOT NULL DEFAULT true
);
CREATE TABLE venues (
  id text PRIMARY KEY, name text NOT NULL, city_id text NOT NULL REFERENCES cities(id), locality text NOT NULL,
  address text NOT NULL, rate integer NOT NULL CHECK (rate>=0), opening text NOT NULL DEFAULT '06:00',
  closing text NOT NULL DEFAULT '22:00', amenities text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE venue_sports (
  venue_id text REFERENCES venues(id) ON DELETE CASCADE, sport_id text REFERENCES sports_categories(id),
  PRIMARY KEY(venue_id,sport_id)
);
CREATE TABLE venue_images (
  venue_id text REFERENCES venues(id) ON DELETE CASCADE, url text NOT NULL, position integer NOT NULL DEFAULT 0,
  PRIMARY KEY(venue_id,position)
);
CREATE TABLE matches (
  id text PRIMARY KEY, title text NOT NULL, sport_id text NOT NULL REFERENCES sports_categories(id),
  venue_id text NOT NULL REFERENCES venues(id), host_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  description text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  skill text NOT NULL, capacity integer NOT NULL CHECK (capacity BETWEEN 2 AND 100),
  existing integer NOT NULL DEFAULT 0 CHECK (existing>=0), price integer NOT NULL CHECK (price>=0),
  venue_cost integer NOT NULL DEFAULT 0 CHECK (venue_cost>=0), beginner boolean NOT NULL DEFAULT false,
  newcomer boolean NOT NULL DEFAULT false, waitlist boolean NOT NULL DEFAULT true,
  equipment text NOT NULL DEFAULT '', rules text NOT NULL DEFAULT '', cancellation text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled','completed')),
  rejection text, published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), CHECK (ends_at>starts_at), CHECK (existing<=capacity)
);
CREATE TABLE match_participants (
  match_id text REFERENCES matches(id) ON DELETE CASCADE, user_id uuid REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(match_id,user_id)
);
CREATE TABLE match_waitlists (
  match_id text REFERENCES matches(id) ON DELETE CASCADE, user_id uuid REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(match_id,user_id)
);
CREATE TABLE match_attendance (
  match_id text, user_id uuid, attended boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(match_id,user_id), FOREIGN KEY(match_id,user_id) REFERENCES match_participants ON DELETE CASCADE
);
CREATE TABLE saved_matches (
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE, match_id text REFERENCES matches(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,match_id)
);
CREATE TABLE favourite_venues (
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE, venue_id text REFERENCES venues(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,venue_id)
);
CREATE TABLE newcomer_pools (
  id text PRIMARY KEY, name text NOT NULL, sport_id text NOT NULL REFERENCES sports_categories(id),
  venue_id text NOT NULL REFERENCES venues(id), starts_at timestamptz NOT NULL, skill text NOT NULL,
  capacity integer NOT NULL CHECK (capacity BETWEEN 2 AND 100), active boolean NOT NULL DEFAULT true,
  assigned_match text REFERENCES matches(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pool_members (
  pool_id text REFERENCES newcomer_pools(id) ON DELETE CASCADE, user_id uuid REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(pool_id,user_id)
);
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title text NOT NULL, body text NOT NULL, href text NOT NULL DEFAULT '/notifications', event_key text,
  read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,event_key)
);
CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, body text NOT NULL,
  city_id text REFERENCES cities(id), audience text NOT NULL DEFAULT 'all' CHECK(audience IN ('all','newcomers','hosts')),
  published boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  category text NOT NULL, description text NOT NULL, target text, evidence text,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewing','resolved','dismissed')),
  note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE match_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id uuid REFERENCES profiles(id) ON DELETE SET NULL, body text NOT NULL, announcement boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE blocked_users (
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE, blocked_id uuid REFERENCES profiles(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,blocked_id), CHECK(user_id<>blocked_id)
);
CREATE TABLE muted_matches (
  user_id uuid REFERENCES profiles(id) ON DELETE CASCADE, match_id text REFERENCES matches(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,match_id)
);
CREATE TABLE platform_settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE admin_activity_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor uuid REFERENCES profiles(id) ON DELETE SET NULL,
  action text NOT NULL, target text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, admin boolean NOT NULL DEFAULT false
);
CREATE TABLE auth_tokens (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify','reset')), expires_at timestamptz NOT NULL
);
CREATE INDEX matches_status_start ON matches(status,starts_at);
CREATE INDEX matches_venue_start ON matches(venue_id,starts_at);
CREATE INDEX match_participants_user ON match_participants(user_id,match_id);
CREATE INDEX match_waitlists_user ON match_waitlists(user_id,match_id);
CREATE INDEX pool_members_user ON pool_members(user_id,pool_id);
CREATE INDEX notifications_user_created ON notifications(user_id,created_at DESC);
CREATE INDEX match_messages_match_created ON match_messages(match_id,created_at DESC);
CREATE INDEX reports_reporter_created ON reports(reporter_id,created_at DESC);
CREATE INDEX venues_city_active ON venues(city_id,active);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX auth_tokens_user_expiry ON auth_tokens(user_id,expires_at);

-- This schema is private to the server. RLS denies ordinary DB roles without a policy.
-- The owning service connection performs application authorization before accessing rows.
REVOKE ALL ON SCHEMA slotin FROM PUBLIC;
DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT tablename FROM pg_tables WHERE schemaname='slotin' LOOP
    EXECUTE format('ALTER TABLE slotin.%I ENABLE ROW LEVEL SECURITY',item.tablename);
  END LOOP;
END $$;
