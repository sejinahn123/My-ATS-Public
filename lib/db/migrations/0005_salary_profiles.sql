ALTER TABLE resumes
  ADD COLUMN IF NOT EXISTS salary_profiles jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS local_only boolean NOT NULL DEFAULT false;
