-- =============================================================
-- Migration 0002: Seed instructor account
-- Password: changeme123  (must be changed after first login)
-- =============================================================
INSERT INTO instructors (email, name, password_hash)
VALUES (
  'mauriciotellezdev@gmail.com',
  'Mauricio',
  '$2b$12$UlQNUoo8kFz8lr.A90TAQ.p9n5OR.5deMn/QpvVSZwf9XGC39gN62'
);
