ALTER TABLE mock_attempts
ADD COLUMN grading_status TEXT NOT NULL DEFAULT 'graded'
CHECK (grading_status IN ('pending', 'graded'));

CREATE INDEX IF NOT EXISTS idx_mock_attempts_grading_status
ON mock_attempts(exam_code, grading_status);
