SET search_path TO slotin, pg_catalog;

-- Preserve manually confirmed seats from Phase 1. Their owner is unknown, so
-- they do not create fictional user profiles or affect user-level statistics.
CREATE TABLE match_guest_slots (
  match_id text REFERENCES matches(id) ON DELETE CASCADE,
  slot_no integer CHECK (slot_no BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(match_id,slot_no)
);
ALTER TABLE match_guest_slots ENABLE ROW LEVEL SECURITY;
INSERT INTO match_guest_slots(match_id,slot_no)
  SELECT m.id,n FROM matches m CROSS JOIN LATERAL generate_series(1,m.existing) AS slots(n);

CREATE FUNCTION sync_guest_slots() RETURNS trigger LANGUAGE plpgsql
SET search_path TO slotin, pg_catalog AS $$
BEGIN
  DELETE FROM match_guest_slots WHERE match_id=NEW.id AND slot_no>NEW.existing;
  INSERT INTO match_guest_slots(match_id,slot_no)
    SELECT NEW.id,n FROM generate_series(1,NEW.existing) AS seats(n) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER match_guest_slots_sync AFTER INSERT OR UPDATE OF existing ON matches
  FOR EACH ROW EXECUTE FUNCTION sync_guest_slots();

CREATE VIEW match_confirmed_slots WITH (security_invoker=true) AS
  SELECT match_id,user_id FROM match_participants WHERE status='confirmed'
  UNION ALL SELECT match_id,NULL::uuid FROM match_guest_slots;
REVOKE ALL ON match_confirmed_slots FROM PUBLIC;
