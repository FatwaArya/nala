-- PubMed references per session (from pipeline)
CREATE TABLE IF NOT EXISTS session_references (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  pmid        TEXT NOT NULL,
  title       TEXT,
  abstract    TEXT,
  url         TEXT NOT NULL,
  published_date TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS session_references_session_id ON session_references(session_id);

ALTER TABLE session_references ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'session_references_org') THEN
    CREATE POLICY session_references_org ON session_references
      USING (session_id IN (
        SELECT id FROM sessions WHERE organisation_id = (
          SELECT organisation_id FROM providers WHERE id = auth.uid()
        )
      ));
  END IF;
END $$;
