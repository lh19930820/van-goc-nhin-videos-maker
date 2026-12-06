ALTER TABLE script_versions ADD COLUMN status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','REJECTED'));
ALTER TABLE script_versions ADD COLUMN content_json TEXT;
ALTER TABLE script_versions ADD COLUMN prompt_version TEXT;
ALTER TABLE script_versions ADD COLUMN provider_name TEXT;
ALTER TABLE script_versions ADD COLUMN model_version TEXT;
ALTER TABLE script_versions ADD COLUMN input_hash TEXT;
