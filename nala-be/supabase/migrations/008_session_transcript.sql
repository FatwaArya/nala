-- Store AI-generated transcript per session
ALTER TABLE sessions
ADD COLUMN IF NOT EXISTS transcript TEXT;

