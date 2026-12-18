-- 001_init.sql · CoolerCheck schema (DESIGN.md §2 ER · §6.2 · §6.3)
-- Idempotent: safe to run more than once (IF NOT EXISTS / CREATE OR REPLACE / ON CONFLICT).
-- gen_random_uuid() is built into PostgreSQL 13+ (compose uses postgres:16-alpine).

-- ---------------------------------------------------------------- users
CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,                       -- scrypt (node:crypto), written by db/seed.ts
  role          text NOT NULL CHECK (role IN ('submitter', 'reviewer', 'admin')),
  unit          text NULL CHECK (unit IN ('U1', 'U2')) -- NULL = all units (reviewer) / none (admin)
);

-- ---------------------------------------------------------------- batches
CREATE TABLE IF NOT EXISTS batches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    int  NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- items (Outbox)
CREATE TABLE IF NOT EXISTS items (
  id              uuid      PRIMARY KEY DEFAULT gen_random_uuid(),
  recv_no         bigserial NOT NULL UNIQUE,          -- receive order; insert rows in file order
  batch_id        uuid      NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  unit            text      NOT NULL CHECK (unit IN ('U1', 'U2')),
  urgent          boolean   NOT NULL DEFAULT false,
  item_name       text      NOT NULL,                 -- original file name
  file_path       text      NOT NULL,
  file_bytes      int       NOT NULL,
  width           int       NULL,
  height          int       NULL,
  status          text      NOT NULL DEFAULT 'QUEUED'
                  CHECK (status IN ('QUEUED','PROCESSING','OK','WARN','ALERT','INVALID','ERROR')),
  original_status text      NULL
                  CHECK (original_status IN ('OK','WARN','ALERT','INVALID','ERROR')),
  seq             bigint    NULL,                     -- first pick order (set once by pick_next)
  attempts        int       NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  cola            int       NULL,
  fanta           int       NULL,
  sprite          int       NULL,
  raw             jsonb     NULL,                     -- model raw output
  upstream        text      NULL,                     -- last X-Upstream
  request_id      text      NULL,                     -- last X-Request-Id
  error           text      NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  picked_at       timestamptz NULL,
  finished_at     timestamptz NULL
);

-- ---------------------------------------------------------------- attempts
CREATE TABLE IF NOT EXISTS attempts (
  id          bigserial PRIMARY KEY,
  item_id     uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  attempt_no  int  NOT NULL CHECK (attempt_no BETWEEN 1 AND 3),
  upstream    text NULL,
  request_id  text NULL,
  http_status int  NULL,                              -- NULL = NGINX could not connect (failed hop)
  latency_ms  int  NULL,
  ok          boolean NOT NULL DEFAULT false,
  error       text NULL,
  started_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- overrides (G8)
CREATE TABLE IF NOT EXISTS overrides (
  id          bigserial PRIMARY KEY,
  item_id     uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  reviewer_id int  NOT NULL REFERENCES users(id),
  old_status  text NOT NULL,
  new_status  text NOT NULL CHECK (new_status IN ('OK','WARN','ALERT','INVALID')),
  reason      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- dispatch_state (single row id=1)
CREATE TABLE IF NOT EXISTS dispatch_state (
  id            int PRIMARY KEY CHECK (id = 1),
  paused        boolean NOT NULL DEFAULT false,
  urgent_streak int     NOT NULL DEFAULT 0
);
INSERT INTO dispatch_state (id, paused, urgent_streak) VALUES (1, false, 0)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- indexes (DESIGN §2)
-- pick + G6 count of P (always small)
CREATE INDEX IF NOT EXISTS items_pending_idx
  ON items (urgent, recv_no) WHERE status IN ('QUEUED', 'PROCESSING');
-- MAX(seq)
CREATE INDEX IF NOT EXISTS items_seq_idx ON items (seq);
-- /results and reports
CREATE INDEX IF NOT EXISTS items_unit_created_idx ON items (unit, created_at);
-- /telemetry
CREATE INDEX IF NOT EXISTS attempts_upstream_started_idx ON attempts (upstream, started_at);
-- FK helpers
CREATE INDEX IF NOT EXISTS items_batch_idx ON items (batch_id);
CREATE INDEX IF NOT EXISTS attempts_item_idx ON attempts (item_id);
CREATE INDEX IF NOT EXISTS overrides_item_idx ON overrides (item_id);

-- ---------------------------------------------------------------- pick_next (G4 · DESIGN §6.3)
-- Usage: SELECT * FROM pick_next($1)   -- $1 = MAX_URGENT_STREAK from lib/rules.ts
-- Returns 0 rows when paused or nothing is QUEUED; otherwise 1 row (the item now PROCESSING).
CREATE OR REPLACE FUNCTION pick_next(max_streak int)
RETURNS SETOF items
LANGUAGE plpgsql
AS $$
DECLARE
  st        record;
  v_id      uuid;
  v_urgent  boolean;
  picked    items%ROWTYPE;
BEGIN
  -- 1) serialize all picks (and G6 inserts) on the dispatch_state row
  SELECT ds.paused, ds.urgent_streak INTO st
    FROM dispatch_state ds WHERE ds.id = 1 FOR UPDATE;
  IF NOT FOUND OR st.paused THEN
    RETURN;                                            -- paused → empty (worker sleeps 200 ms)
  END IF;

  -- 2) streak below cap → urgent first (no need to check whether normal is waiting)
  IF st.urgent_streak < max_streak THEN
    SELECT i.id, i.urgent INTO v_id, v_urgent
      FROM items i WHERE i.urgent AND i.status = 'QUEUED'
     ORDER BY i.recv_no LIMIT 1 FOR UPDATE SKIP LOCKED;
  END IF;

  -- 3) streak at cap, or no urgent waiting → normal
  IF v_id IS NULL THEN
    SELECT i.id, i.urgent INTO v_id, v_urgent
      FROM items i WHERE NOT i.urgent AND i.status = 'QUEUED'
     ORDER BY i.recv_no LIMIT 1 FOR UPDATE SKIP LOCKED;
  END IF;

  -- 4) streak at cap but no normal waiting → continue with urgent
  IF v_id IS NULL AND st.urgent_streak >= max_streak THEN
    SELECT i.id, i.urgent INTO v_id, v_urgent
      FROM items i WHERE i.urgent AND i.status = 'QUEUED'
     ORDER BY i.recv_no LIMIT 1 FOR UPDATE SKIP LOCKED;
  END IF;

  IF v_id IS NULL THEN
    RETURN;                                            -- nothing queued
  END IF;

  -- 5) mark PROCESSING; seq only on the first pick (kept on requeue by the stale scanner)
  UPDATE items
     SET status    = 'PROCESSING',
         picked_at = now(),
         seq       = COALESCE(seq, (SELECT COALESCE(MAX(x.seq), 0) + 1 FROM items x))
   WHERE id = v_id
  RETURNING * INTO picked;

  -- 6) streak: +1 for urgent, reset to 0 for normal
  UPDATE dispatch_state
     SET urgent_streak = CASE WHEN v_urgent THEN urgent_streak + 1 ELSE 0 END
   WHERE id = 1;

  RETURN NEXT picked;
  RETURN;
END;
$$;
