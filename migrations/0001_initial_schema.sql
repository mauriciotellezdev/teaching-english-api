-- =============================================================
-- Migration 0001: Initial schema
-- =============================================================

-- -----------------------------------------------
-- Instructor accounts
-- -----------------------------------------------
CREATE TABLE instructors (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT    NOT NULL UNIQUE,
  name        TEXT    NOT NULL,
  password_hash TEXT  NOT NULL,  -- bcrypt hash
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------
-- Curriculum levels
-- -----------------------------------------------
CREATE TABLE levels (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT    NOT NULL UNIQUE,  -- e.g. '1A', '1B', '1C', '2'
  sort_order  INTEGER NOT NULL UNIQUE,
  label       TEXT    NOT NULL,
  description TEXT
);

-- -----------------------------------------------
-- Students
-- -----------------------------------------------
CREATE TABLE students (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name    TEXT    NOT NULL,
  access_code   TEXT    NOT NULL,          -- 4-digit code, stored in clear text per PRD
  level_id      INTEGER NOT NULL REFERENCES levels(id),
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------
-- Classes
-- -----------------------------------------------
CREATE TABLE classes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  instructor_id INTEGER NOT NULL REFERENCES instructors(id),
  is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- -----------------------------------------------
-- Class membership — one class per student
-- -----------------------------------------------
CREATE TABLE class_memberships (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL UNIQUE REFERENCES students(id),  -- UNIQUE enforces one class per student
  class_id   INTEGER NOT NULL REFERENCES classes(id),
  joined_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_class_memberships_class ON class_memberships(class_id);

-- -----------------------------------------------
-- Lessons
-- -----------------------------------------------
CREATE TABLE lessons (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  title           TEXT    NOT NULL,
  level_id        INTEGER NOT NULL REFERENCES levels(id),
  sort_order      INTEGER,                -- optional ordering within a level
  -- structured content stored as JSON columns for flexibility
  reading_passage TEXT,                  -- markdown or plain text
  vocabulary      TEXT,                  -- JSON array of vocab entries
  pronunciation   TEXT,                  -- JSON array of pronunciation entries
  etymology       TEXT,                  -- JSON array of etymology notes
  grammar         TEXT,                  -- JSON array of grammar sections
  comprehension   TEXT,                  -- JSON array of comprehension questions
  prerequisites   TEXT,                  -- JSON array of lesson IDs that should precede this
  metadata        TEXT,                  -- JSON object for extra content-production metadata
  is_published    INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_lessons_level ON lessons(level_id);

-- -----------------------------------------------
-- Sessions
-- -----------------------------------------------
CREATE TABLE sessions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  token         TEXT    NOT NULL UNIQUE,  -- opaque URL token (UUID)
  class_id      INTEGER NOT NULL REFERENCES classes(id),
  instructor_id INTEGER NOT NULL REFERENCES instructors(id),
  lesson_id     INTEGER REFERENCES lessons(id),  -- null until instructor publishes
  current_reader_id INTEGER REFERENCES students(id),
  status        TEXT    NOT NULL DEFAULT 'preparing'
                CHECK (status IN ('preparing', 'active', 'ended')),
  started_at    TEXT,
  ended_at      TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_sessions_class ON sessions(class_id);
CREATE INDEX idx_sessions_token ON sessions(token);

-- -----------------------------------------------
-- Session participants
-- -----------------------------------------------
CREATE TABLE session_participants (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id      INTEGER NOT NULL REFERENCES sessions(id),
  student_id      INTEGER NOT NULL REFERENCES students(id),
  attendance      TEXT    NOT NULL DEFAULT 'present'
                  CHECK (attendance IN ('present', 'absent')),
  is_connected    INTEGER NOT NULL DEFAULT 0 CHECK (is_connected IN (0, 1)),
  connected_at    TEXT,
  disconnected_at TEXT,
  UNIQUE (session_id, student_id)
);

CREATE INDEX idx_session_participants_session ON session_participants(session_id);

-- -----------------------------------------------
-- Class lesson history (shared progress)
-- -----------------------------------------------
CREATE TABLE class_lesson_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id    INTEGER NOT NULL REFERENCES classes(id),
  lesson_id   INTEGER NOT NULL REFERENCES lessons(id),
  session_id  INTEGER NOT NULL REFERENCES sessions(id),
  completed_at TEXT   NOT NULL DEFAULT (datetime('now')),
  UNIQUE (class_id, lesson_id)
);

CREATE INDEX idx_class_lesson_history_class ON class_lesson_history(class_id);

-- -----------------------------------------------
-- Individual student lesson progress
-- -----------------------------------------------
CREATE TABLE student_lesson_progress (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id   INTEGER NOT NULL REFERENCES students(id),
  lesson_id    INTEGER NOT NULL REFERENCES lessons(id),
  session_id   INTEGER NOT NULL REFERENCES sessions(id),
  completed_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (student_id, lesson_id)
);

CREATE INDEX idx_student_lesson_progress_student ON student_lesson_progress(student_id);

-- -----------------------------------------------
-- User preferences (theme etc.)
-- -----------------------------------------------
CREATE TABLE user_preferences (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  -- belongs to either an instructor or a student, not both
  instructor_id INTEGER UNIQUE REFERENCES instructors(id),
  student_id    INTEGER UNIQUE REFERENCES students(id),
  theme      TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (instructor_id IS NOT NULL AND student_id IS NULL) OR
    (instructor_id IS NULL AND student_id IS NOT NULL)
  )
);

-- -----------------------------------------------
-- Auth tokens (instructor + student web sessions)
-- -----------------------------------------------
CREATE TABLE auth_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  token        TEXT    NOT NULL UNIQUE,  -- secure random token
  token_type   TEXT    NOT NULL CHECK (token_type IN ('instructor', 'student')),
  instructor_id INTEGER REFERENCES instructors(id),
  student_id    INTEGER REFERENCES students(id),
  expires_at   TEXT    NOT NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (token_type = 'instructor' AND instructor_id IS NOT NULL AND student_id IS NULL) OR
    (token_type = 'student'    AND student_id    IS NOT NULL AND instructor_id IS NULL)
  )
);

CREATE INDEX idx_auth_tokens_token ON auth_tokens(token);

-- -----------------------------------------------
-- Seed: curriculum levels
-- -----------------------------------------------
INSERT INTO levels (code, sort_order, label, description) VALUES
  ('1A', 10, 'Level 1A — Individual Vocabulary',   'Individual words with Spanish meaning and pronunciation'),
  ('1B', 20, 'Level 1B — Simple Sentences',         'Very short sentences using familiar vocabulary'),
  ('1C', 30, 'Level 1C — Predictable Reading',      'Short repetitive passages with simple rhythm'),
  ('2',  40, 'Level 2 — Beginning Reading',         'Short situational passages with everyday vocabulary'),
  ('3',  50, 'Level 3 — Developing Reading',        'Longer passages with varied sentence structures');
