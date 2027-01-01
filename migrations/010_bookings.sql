SET search_path TO slotin, pg_catalog;

ALTER TABLE venues ADD COLUMN booking_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE venues ADD COLUMN contact_phone text;

CREATE TABLE booking_facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id text NOT NULL REFERENCES venues(id),
  name text NOT NULL,
  facility_type text NOT NULL,
  photo text,
  hourly_rate integer NOT NULL CHECK (hourly_rate BETWEEN 0 AND 1000000),
  cancellation_minutes integer NOT NULL CHECK (cancellation_minutes BETWEEN 0 AND 10080),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (venue_id, name)
);
CREATE TABLE booking_facility_sports (
  facility_id uuid REFERENCES booking_facilities(id) ON DELETE CASCADE,
  sport_id text REFERENCES sports_categories(id),
  PRIMARY KEY (facility_id, sport_id)
);
CREATE TABLE booking_schedules (
  facility_id uuid REFERENCES booking_facilities(id) ON DELETE CASCADE,
  weekday integer CHECK (weekday BETWEEN 0 AND 6),
  opens_minute integer NOT NULL CHECK (opens_minute >= 0 AND opens_minute % 30 = 0),
  closes_minute integer NOT NULL CHECK (closes_minute <= 1440 AND closes_minute % 30 = 0),
  CHECK (opens_minute < closes_minute),
  PRIMARY KEY (facility_id, weekday)
);
CREATE TABLE booking_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id uuid NOT NULL REFERENCES booking_facilities(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  reason text NOT NULL
);
CREATE INDEX booking_blocks_facility_time ON booking_blocks(facility_id, starts_at, ends_at);

CREATE TABLE booking_reservations (
  id uuid PRIMARY KEY,
  facility_id uuid NOT NULL REFERENCES booking_facilities(id),
  user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  offline_name text,
  source text NOT NULL CHECK (source IN ('player','offline')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  total_paise integer NOT NULL CHECK (total_paise >= 0),
  cancellation_minutes integer NOT NULL CHECK (cancellation_minutes BETWEEN 0 AND 10080),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','not_required')),
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  cancellation_reason text
);
CREATE INDEX booking_reservations_facility_time ON booking_reservations(facility_id, starts_at, ends_at)
  WHERE cancelled_at IS NULL;
CREATE INDEX booking_reservations_owner ON booking_reservations(user_id, starts_at DESC);

ALTER TABLE booking_facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_facility_sports ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_reservations ENABLE ROW LEVEL SECURITY;
