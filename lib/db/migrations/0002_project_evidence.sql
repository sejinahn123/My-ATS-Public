BEGIN;
CREATE TABLE IF NOT EXISTS projects (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS projects_user_idx ON projects(user_id);
CREATE TABLE IF NOT EXISTS project_evidence_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  original_name text NOT NULL,
  extension text NOT NULL,
  mime_type text NOT NULL,
  byte_size integer NOT NULL,
  sha256 text NOT NULL,
  status text NOT NULL DEFAULT 'processing',
  error_code text,
  error_message text,
  extractor_version text NOT NULL DEFAULT '1',
  extracted_chars integer NOT NULL DEFAULT 0,
  segment_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT project_evidence_files_status_check CHECK (status IN ('processing','ready','needs_processing','failed'))
);
CREATE INDEX IF NOT EXISTS project_evidence_files_project_idx ON project_evidence_files(project_id);
CREATE TABLE IF NOT EXISTS project_evidence_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL REFERENCES project_evidence_files(id) ON DELETE CASCADE,
  ordinal integer NOT NULL,
  text text NOT NULL,
  location jsonb NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS project_evidence_segments_file_ordinal_idx ON project_evidence_segments(file_id, ordinal);
COMMIT;
