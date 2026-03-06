-- Pipeline resilience: per-node checkpoints and error message on sessions

CREATE TABLE IF NOT EXISTS session_checkpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  node_name text NOT NULL,
  output jsonb NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE (session_id, node_name)
);

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS error_message text;

