BEGIN;
CREATE TABLE IF NOT EXISTS project_interview_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resume_id integer REFERENCES resumes(id) ON DELETE SET NULL, company_id integer REFERENCES companies(id) ON DELETE SET NULL,
  resume_snapshot jsonb NOT NULL, company_snapshot jsonb, project_ids jsonb NOT NULL,
  initial_candidates jsonb NOT NULL, initial_retrieval jsonb NOT NULL,
  max_questions integer NOT NULL, max_follow_up_depth integer NOT NULL,
  status text NOT NULL DEFAULT 'prepared', revision integer NOT NULL DEFAULT 0,
  attempt_id uuid, started_at timestamptz, error_code text, error_message text,
  prompt_version text NOT NULL DEFAULT 'project-interview-v1', created_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
  CONSTRAINT project_interview_status_check CHECK (status IN ('prepared','blocked','active','processing','completed','ended','failed')),
  CONSTRAINT project_interview_limits_check CHECK (max_questions BETWEEN 3 AND 10 AND max_follow_up_depth BETWEEN 0 AND 3 AND revision >= 0)
);
CREATE INDEX IF NOT EXISTS project_interview_user_created_idx ON project_interview_sessions(user_id,created_at);
CREATE TABLE IF NOT EXISTS project_interview_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES project_interview_sessions(id) ON DELETE CASCADE,
  ordinal integer NOT NULL, depth integer NOT NULL, topic_root_id uuid NOT NULL, parent_turn_id uuid,
  question jsonb NOT NULL, decision text NOT NULL, transition_reason text NOT NULL,
  question_candidates jsonb NOT NULL, feedback_candidates jsonb,
  answer_text text, answer_revision integer NOT NULL DEFAULT 0, answer_input_mode text NOT NULL DEFAULT 'text', answer_metadata jsonb NOT NULL DEFAULT '{}',
  feedback jsonb, invalidated_next_questions jsonb NOT NULL DEFAULT '[]',
  question_generation_source text NOT NULL, feedback_generation_source text,
  question_model text NOT NULL, feedback_model text, created_at timestamptz NOT NULL DEFAULT now(), answered_at timestamptz,
  CONSTRAINT project_interview_turn_limits_check CHECK (ordinal BETWEEN 1 AND 10 AND depth BETWEEN 0 AND 3 AND answer_revision >= 0),
  CONSTRAINT project_interview_turn_source_check CHECK (question_generation_source IN ('provider','test_mock') AND (feedback_generation_source IS NULL OR feedback_generation_source IN ('provider','test_mock')))
);
CREATE UNIQUE INDEX IF NOT EXISTS project_interview_turn_order_idx ON project_interview_turns(session_id,ordinal);
COMMIT;
