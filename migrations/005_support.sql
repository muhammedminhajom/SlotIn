SET search_path TO slotin,pg_catalog;

ALTER TABLE profiles ADD COLUMN terms_version text,
  ADD COLUMN legal_acknowledged_at timestamptz;

CREATE TABLE support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number text UNIQUE NOT NULL DEFAULT ('SL-' || upper(replace(gen_random_uuid()::text,'-',''))),
  user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text NOT NULL,
  category text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'New' CHECK (status IN ('New','Open','In Progress','Resolved','Closed')),
  priority text NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low','Normal','High','Urgent')),
  assigned_to uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX support_recent_idx ON support_requests(created_at DESC,id);
CREATE INDEX support_status_idx ON support_requests(status,created_at DESC);
CREATE INDEX support_email_idx ON support_requests(email,created_at DESC);

CREATE TABLE support_replies (
  id uuid PRIMARY KEY,
  ticket_id uuid NOT NULL REFERENCES support_requests(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_reply_history_idx ON support_replies(ticket_id,created_at,id);
ALTER TABLE support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_replies ENABLE ROW LEVEL SECURITY;

ALTER TABLE email_outbox ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN support_ticket_id uuid REFERENCES support_requests(id) ON DELETE CASCADE,
  ADD CONSTRAINT email_outbox_target CHECK ((user_id IS NULL) <> (support_ticket_id IS NULL)),
  ADD CONSTRAINT email_outbox_support_event UNIQUE (support_ticket_id,kind,event_key);
