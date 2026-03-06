-- Rebuild IVFFlat index after embedding dimension changed to 384
DROP INDEX IF EXISTS icd10_vec;
CREATE INDEX icd10_vec ON icd10_codes USING ivfflat (embedding vector_cosine_ops) WITH (lists = 200);
