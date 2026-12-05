-- Up Migration

-- The coordinator's chosen planning term (BRIEF §6, 2026-12-01). At most one term has
-- the flag; with none, the app falls back to the newest forecast run's target term.
ALTER TABLE academic_term ADD COLUMN is_planning_term boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX academic_term_one_planning_term ON academic_term ((true)) WHERE is_planning_term;

-- Down Migration

DROP INDEX academic_term_one_planning_term;
ALTER TABLE academic_term DROP COLUMN is_planning_term;
