SET search_path TO slotin,pg_catalog;

CREATE TABLE email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind text NOT NULL,
  event_key text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','failed','uncertain','skipped')),
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  error_code text,
  UNIQUE (user_id, kind, event_key)
);

CREATE INDEX email_outbox_pending_idx ON email_outbox (available_at, created_at) WHERE status='pending';
CREATE INDEX email_outbox_sending_idx ON email_outbox (updated_at) WHERE status='sending';
ALTER TABLE email_outbox ENABLE ROW LEVEL SECURITY;

CREATE TABLE auth_email_requests (
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
  requested_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, purpose)
);
ALTER TABLE auth_email_requests ENABLE ROW LEVEL SECURITY;
