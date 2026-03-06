-- Drop the old IVFFlat index before changing the vector dimension
DROP INDEX IF EXISTS icd10_vec;

-- Adjust icd10_codes.embedding dimension to match Supabase/gte-small (384)
ALTER TABLE icd10_codes
  ALTER COLUMN embedding TYPE vector(384);
