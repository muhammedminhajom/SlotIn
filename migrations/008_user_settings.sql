SET search_path TO slotin,pg_catalog;

ALTER TABLE profiles ADD COLUMN username text,
  ADD COLUMN deactivated_at timestamptz,
  ADD CONSTRAINT profiles_username_format CHECK (username ~ '^[a-z0-9_]{3,30}$');
CREATE UNIQUE INDEX profiles_username_unique ON profiles(username) WHERE username IS NOT NULL;

CREATE TABLE user_settings (
  user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  preferences jsonb NOT NULL DEFAULT '{}',
  CHECK (jsonb_typeof(preferences)='object')
);
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE sessions ADD COLUMN device_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  ADD COLUMN device text,
  ADD COLUMN browser text,
  ADD COLUMN last_active_at timestamptz;
ALTER TABLE blocked_users ADD COLUMN blocked_at timestamptz;
ALTER TABLE blocked_users ALTER COLUMN blocked_at SET DEFAULT now();
ALTER TABLE support_requests ADD COLUMN screenshot text;

CREATE TABLE login_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  device text,
  browser text,
  succeeded boolean NOT NULL,
  device_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_activity_owner ON login_activity(user_id, created_at DESC);
CREATE INDEX login_activity_known_device ON login_activity(user_id,device_key) WHERE succeeded;
ALTER TABLE login_activity ENABLE ROW LEVEL SECURITY;

CREATE TABLE pending_email_changes (
  user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
ALTER TABLE pending_email_changes ENABLE ROW LEVEL SECURITY;

CREATE TABLE saved_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  city_id text NOT NULL REFERENCES cities(id),
  locality text NOT NULL,
  label text NOT NULL,
  UNIQUE(user_id, city_id, locality)
);
ALTER TABLE saved_locations ENABLE ROW LEVEL SECURITY;

ALTER TABLE notifications ADD COLUMN visible_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN delivery_pending boolean NOT NULL DEFAULT false,
  ADD COLUMN delivery_minutes smallint,
  ADD COLUMN delivery_expires_at timestamptz;
CREATE INDEX notifications_pending_idx ON notifications(visible_at) WHERE delivery_pending AND dismissed_at IS NULL;
