PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS mock_exams (
  exam_code TEXT PRIMARY KEY COLLATE NOCASE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'TSA',
  is_open INTEGER NOT NULL DEFAULT 0 CHECK (is_open IN (0, 1)),
  results_published INTEGER NOT NULL DEFAULT 0 CHECK (results_published IN (0, 1)),
  result_release_at TEXT,
  sheet_url TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mock_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_code TEXT NOT NULL COLLATE NOCASE,
  phone TEXT NOT NULL,
  phone_last4 TEXT NOT NULL,
  full_name TEXT NOT NULL,
  date_of_birth TEXT,
  email TEXT,
  school TEXT,
  class_name TEXT,
  province TEXT,
  note TEXT,
  metadata_json TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  checked_in_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (exam_code) REFERENCES mock_exams(exam_code) ON DELETE CASCADE,
  UNIQUE (exam_code, phone)
);

CREATE INDEX IF NOT EXISTS idx_mock_candidates_phone ON mock_candidates(phone);
CREATE INDEX IF NOT EXISTS idx_mock_candidates_exam ON mock_candidates(exam_code);

CREATE TABLE IF NOT EXISTS mock_answer_keys (
  exam_code TEXT NOT NULL COLLATE NOCASE,
  subject TEXT NOT NULL,
  question_no TEXT NOT NULL,
  question_type TEXT NOT NULL,
  correct_answer_json TEXT NOT NULL,
  accepted_answers_json TEXT,
  tolerance REAL,
  points REAL NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (exam_code, subject, question_no),
  FOREIGN KEY (exam_code) REFERENCES mock_exams(exam_code) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mock_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_code TEXT NOT NULL COLLATE NOCASE,
  candidate_id INTEGER NOT NULL,
  score REAL NOT NULL,
  max_score REAL NOT NULL,
  correct_count INTEGER NOT NULL,
  total_questions INTEGER NOT NULL,
  section_scores_json TEXT NOT NULL,
  answers_json TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (exam_code) REFERENCES mock_exams(exam_code) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES mock_candidates(id) ON DELETE CASCADE,
  UNIQUE (exam_code, candidate_id)
);

CREATE INDEX IF NOT EXISTS idx_mock_attempts_exam_score ON mock_attempts(exam_code, score DESC);

