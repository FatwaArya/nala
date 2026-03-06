-- Extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Organisations (clinics)
CREATE TABLE IF NOT EXISTS organisations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  slug        TEXT UNIQUE NOT NULL,
  plan        TEXT DEFAULT 'starter',  -- starter | pro | enterprise
  settings    JSONB DEFAULT '{}',
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Providers (clinician accounts, linked to Supabase auth.users)
CREATE TABLE IF NOT EXISTS providers (
  id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organisation_id UUID REFERENCES organisations(id),
  display_name    TEXT NOT NULL,
  specialty       TEXT,
  str_number      TEXT,   -- Indonesian medical licence
  language        TEXT DEFAULT 'id',  -- id | en
  role            TEXT DEFAULT 'provider',  -- provider | admin | owner
  onboarded_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Sessions (one per patient encounter)
CREATE TABLE IF NOT EXISTS sessions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id      UUID NOT NULL REFERENCES providers(id),
  organisation_id  UUID NOT NULL REFERENCES organisations(id),
  patient_ref      TEXT,   -- anonymised reference only — no PHI
  status           TEXT DEFAULT 'recording',
                   -- recording | processing | review | complete | error
  note_format      TEXT DEFAULT 'SOAP',  -- SOAP | DAP | BIRP
  audio_path       TEXT,   -- Supabase Storage path; auto-deleted at 24h
  duration_seconds INTEGER,
  pipeline_run_id  TEXT,   -- LangSmith trace ID
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  completed_at     TIMESTAMPTZ
);

-- Clinical notes (SOAP stored as columns for fast querying)
CREATE TABLE IF NOT EXISTS clinical_notes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      UUID UNIQUE NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  subjective      TEXT,
  objective       TEXT,
  assessment      TEXT,
  plan            TEXT,
  ai_draft_json   JSONB,   -- raw AI output snapshot before edits
  provider_edited BOOLEAN DEFAULT false,
  locked          BOOLEAN DEFAULT false,  -- true after export
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  edited_at       TIMESTAMPTZ
);

-- ICD-10 code suggestions per session
CREATE TABLE IF NOT EXISTS code_suggestions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  code        TEXT NOT NULL,
  description TEXT NOT NULL,
  probability FLOAT,
  status      TEXT DEFAULT 'pending',  -- pending | accepted | rejected
  source      TEXT DEFAULT 'ai',       -- ai | manual
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Clinical alerts per save/export
CREATE TABLE IF NOT EXISTS clinical_alerts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  severity     TEXT NOT NULL,  -- critical | high | medium | low
  category     TEXT NOT NULL,  -- drug_interaction | allergy | contradiction | gap | dosage
  message      TEXT NOT NULL,
  acknowledged BOOLEAN DEFAULT false,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- Audit log (HIPAA requirement — 7-year retention)
CREATE TABLE IF NOT EXISTS audit_log (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id   UUID REFERENCES providers(id),
  action     TEXT NOT NULL,   -- note.edit | session.export | alerts.check
  resource   TEXT NOT NULL,   -- session:uuid
  metadata   JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ICD-10 code library with pgvector embeddings
CREATE TABLE IF NOT EXISTS icd10_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL,
  is_billable BOOLEAN DEFAULT true,
  embedding   VECTOR(1536),   -- text-embedding-3-small
  version     TEXT DEFAULT 'ICD-10-CM-2025'
);

-- IVFFlat vector index is created in 003_rebuild_icd10_vec_index.sql
CREATE INDEX IF NOT EXISTS icd10_fts ON icd10_codes USING GIN(to_tsvector('english', description));

-- Row-Level Security — providers see only their org's data
ALTER TABLE sessions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_notes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE code_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_alerts ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'sessions_org') THEN
    CREATE POLICY sessions_org ON sessions
      USING (organisation_id = (
        SELECT organisation_id FROM providers WHERE id = auth.uid()));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'notes_access') THEN
    CREATE POLICY notes_access ON clinical_notes
      USING (session_id IN (
        SELECT id FROM sessions WHERE provider_id = auth.uid()
        UNION
        SELECT s.id FROM sessions s
        JOIN providers p ON p.organisation_id = s.organisation_id
        WHERE p.id = auth.uid() AND p.role IN ('admin', 'owner')));
  END IF;
END $$;
