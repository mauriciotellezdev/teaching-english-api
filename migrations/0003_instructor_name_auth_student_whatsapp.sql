-- =============================================================
-- Migration 0003: Instructor uses name+password (not email).
--                 Student gets a whatsapp_number as unique key.
-- =============================================================

-- Add name-based login to instructors (keep email as optional contact field)
ALTER TABLE instructors ADD COLUMN login_name TEXT;
UPDATE instructors SET login_name = lower(replace(name, ' ', ''));

-- Now make it NOT NULL via a new table (SQLite can't add NOT NULL without default)
-- We'll enforce NOT NULL via application logic and a unique index
CREATE UNIQUE INDEX idx_instructors_login_name ON instructors(login_name);

-- Add whatsapp_number to students (unique, used as the stable identifier)
ALTER TABLE students ADD COLUMN whatsapp_number TEXT;
CREATE UNIQUE INDEX idx_students_whatsapp ON students(whatsapp_number)
  WHERE whatsapp_number IS NOT NULL;

-- Update seed instructor: Mark, login name 'mark', code 4200 (stored as password hash)
-- Password hash for '4200' (bcrypt, 12 rounds):
UPDATE instructors
SET
  name       = 'Mark',
  login_name = 'mark',
  password_hash = '$2b$12$bXYL5ZCm2Sk2jwkVLWmkm.pZH8AaI1orlOTuS/Jtzi1TPWLB0NTWm'
WHERE id = 1;
