-- Store clarifying questions from pipeline on session (JSONB array of strings)
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS clarifying_questions JSONB DEFAULT '[]';
