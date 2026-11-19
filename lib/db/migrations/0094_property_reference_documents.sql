ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS reference_documents jsonb NOT NULL DEFAULT '[]'::jsonb;
