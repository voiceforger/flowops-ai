-- FlowOps AI — initial schema
-- Applied by web/scripts/migrate.mjs (tracked in schema_migrations). Safe to run once per database.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS complaint_reference_seq START 1001;

-- ---------------------------------------------------------------------------
-- Complaints: one row per customer complaint. PostgreSQL is the single source of truth.
-- ---------------------------------------------------------------------------
CREATE TABLE complaints (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference              text NOT NULL UNIQUE DEFAULT ('FO-' || lpad(nextval('complaint_reference_seq')::text, 5, '0')),
  customer_name          text NOT NULL CHECK (char_length(customer_name) BETWEEN 2 AND 120),
  customer_email         text NOT NULL CHECK (char_length(customer_email) BETWEEN 3 AND 254),
  subject                text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 200),
  description            text NOT NULL CHECK (char_length(description) BETWEEN 10 AND 5000),
  product                text NOT NULL CHECK (char_length(product) BETWEEN 2 AND 120),
  submitted_on           date NOT NULL,
  status                 text NOT NULL DEFAULT 'New'
                           CHECK (status IN ('New','Assigned','In Progress','Waiting for Customer','Resolved','Closed')),
  category               text NOT NULL DEFAULT 'Other'
                           CHECK (category IN ('Installation','Technical Support','Billing','Delivery','Product Defect','Customer Service','Other')),
  priority               text NOT NULL DEFAULT 'Medium'
                           CHECK (priority IN ('Low','Medium','High','Critical')),
  department             text NOT NULL DEFAULT 'Customer Care',
  requires_manual_review boolean NOT NULL DEFAULT false,
  idempotency_key        text UNIQUE,
  processed_via          text NOT NULL DEFAULT 'n8n' CHECK (processed_via IN ('n8n','direct','seed')),
  is_demo                boolean NOT NULL DEFAULT false,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  resolved_at            timestamptz
);

CREATE INDEX complaints_created_at_idx ON complaints (created_at DESC);
CREATE INDEX complaints_status_idx     ON complaints (status);
CREATE INDEX complaints_category_idx   ON complaints (category);
CREATE INDEX complaints_priority_idx   ON complaints (priority);
CREATE INDEX complaints_dedupe_idx     ON complaints (lower(customer_email), subject, created_at DESC);

-- ---------------------------------------------------------------------------
-- AI analysis: the original recommendation, kept for audit even after staff change fields.
-- ---------------------------------------------------------------------------
CREATE TABLE ai_analyses (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id           uuid NOT NULL UNIQUE REFERENCES complaints(id) ON DELETE CASCADE,
  mode                   text NOT NULL CHECK (mode IN ('live','demo','fallback')),
  provider               text NOT NULL,
  model                  text,
  category               text NOT NULL,
  priority               text NOT NULL,
  sentiment              text NOT NULL CHECK (sentiment IN ('Positive','Neutral','Negative')),
  summary                text NOT NULL,
  suggested_department   text NOT NULL,
  suggested_action       text NOT NULL,
  escalation_recommended boolean NOT NULL,
  error                  text,
  latency_ms             integer,
  raw_response           jsonb,
  created_at             timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Internal notes written by staff.
-- ---------------------------------------------------------------------------
CREATE TABLE complaint_notes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  author       text NOT NULL,
  body         text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX complaint_notes_complaint_idx ON complaint_notes (complaint_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Audit trail: one row per created record / changed field / note.
-- ---------------------------------------------------------------------------
CREATE TABLE complaint_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  event_type   text NOT NULL,
  field        text,
  old_value    text,
  new_value    text,
  actor        text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX complaint_events_complaint_idx ON complaint_events (complaint_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Notifications: honest delivery log. 'sent' only after an SMTP server accepted the message.
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid REFERENCES complaints(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('ops_new_complaint','customer_status_update','daily_summary')),
  channel      text NOT NULL DEFAULT 'email',
  recipient    text,
  subject      text NOT NULL,
  status       text NOT NULL CHECK (status IN ('pending','sent','failed','skipped')),
  reason       text,
  workflow     text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  sent_at      timestamptz
);
CREATE INDEX notifications_created_idx ON notifications (created_at DESC);
CREATE INDEX notifications_complaint_idx ON notifications (complaint_id);

-- ---------------------------------------------------------------------------
-- Automation events: execution log written by n8n workflows and by the app's fallback path.
-- ---------------------------------------------------------------------------
CREATE TABLE automation_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow     text NOT NULL,
  level        text NOT NULL CHECK (level IN ('info','warning','error')),
  event        text NOT NULL,
  message      text NOT NULL,
  complaint_id uuid REFERENCES complaints(id) ON DELETE SET NULL,
  details      jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX automation_events_created_idx ON automation_events (created_at DESC);
CREATE INDEX automation_events_workflow_idx ON automation_events (workflow, created_at DESC);
