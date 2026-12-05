-- Up Migration

-- Soft delete for students who left (Omar, 2026-12-01: transferred and graduated students
-- are excluded from calculations and cannot sign in). The row and its history stay.
-- status_changed_at is null until the first change.
ALTER TABLE student
  ADD COLUMN status varchar(16) NOT NULL DEFAULT 'active',
  ADD COLUMN status_changed_at timestamptz,
  ADD CONSTRAINT student_status_check CHECK (status IN ('active', 'graduated', 'transferred'));

-- Down Migration

ALTER TABLE student
  DROP CONSTRAINT student_status_check,
  DROP COLUMN status_changed_at,
  DROP COLUMN status;
