BEGIN;
CREATE TABLE IF NOT EXISTS evidence_feedback_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resume_id integer REFERENCES resumes(id) ON DELETE SET NULL,
  title text NOT NULL, source text NOT NULL, document_text text NOT NULL,
  project_ids jsonb NOT NULL, units jsonb NOT NULL, candidates jsonb NOT NULL, retrieval jsonb NOT NULL,
  status text NOT NULL DEFAULT 'prepared', feedback jsonb,
  error_code text, error_message text, model text,
  prompt_version text NOT NULL DEFAULT 'evidence-feedback-v1', attempt_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, completed_at timestamptz,
  CONSTRAINT evidence_feedback_status_check CHECK (status IN ('prepared','processing','completed','blocked','failed')),
  CONSTRAINT evidence_feedback_source_check CHECK (source IN ('resume','cover_letter','combined','manual'))
);
CREATE INDEX IF NOT EXISTS evidence_feedback_user_created_idx ON evidence_feedback_analyses(user_id, created_at);
COMMIT;
