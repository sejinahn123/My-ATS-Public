ALTER TABLE resumes
  ADD COLUMN IF NOT EXISTS career_dashboard jsonb NOT NULL DEFAULT '{}'::jsonb;
