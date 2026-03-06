-- Organisation onboarding fields
ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS clinic_type TEXT, -- gp | specialist | hospital | puskesmas
  ADD COLUMN IF NOT EXISTS bpjs_code TEXT;

