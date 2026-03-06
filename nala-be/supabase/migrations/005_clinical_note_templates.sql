-- Clinical note templates (org-level and provider-level)
CREATE TABLE IF NOT EXISTS clinical_note_templates (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  provider_id     UUID REFERENCES providers(id) ON DELETE CASCADE,  -- null = org-level
  name            TEXT NOT NULL,
  subjective      TEXT DEFAULT '',
  objective       TEXT DEFAULT '',
  assessment      TEXT DEFAULT '',
  plan            TEXT DEFAULT '',
  is_default      BOOLEAN DEFAULT false,  -- org default for new sessions
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_templates_org ON clinical_note_templates(organisation_id);
CREATE INDEX IF NOT EXISTS idx_templates_provider ON clinical_note_templates(provider_id);

-- Sessions: track which template was used
ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS template_id UUID REFERENCES clinical_note_templates(id);

-- RLS for clinical_note_templates
ALTER TABLE clinical_note_templates ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'templates_org_and_personal') THEN
    CREATE POLICY templates_org_and_personal ON clinical_note_templates
      USING (
        organisation_id = (SELECT organisation_id FROM providers WHERE id = auth.uid())
        AND (
          provider_id IS NULL  -- org templates visible to all
          OR provider_id = auth.uid()  -- personal templates visible to owner
        )
      );
  END IF;
END $$;
