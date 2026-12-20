-- Courses with student demand but no stored component, so no sections were counted: ARTS 201, ARTS 205, PSCI 201,
-- CSCI 482 (extract-only codes) and CSCI 112. One lecture section size of 60, the default lecture size (Omar asked
-- for the five to be added on 2026-12-21 and gave no number). Provisional until the doctor confirms.
-- ON CONFLICT DO NOTHING: a size changed later by an admin is never reset by a re-run.
INSERT INTO class_size (component, course_id, size, is_provisional, source_reference)
SELECT 'lecture', c.id, 60, true, 'Default lecture size 60 (Omar, 2026-12-21: add the five courses); provisional, no number given'
  FROM course c
  JOIN bylaw b ON b.id = c.bylaw_id AND b.code = 'old_cs'
 WHERE c.code IN ('ARTS 201', 'ARTS 205', 'PSCI 201', 'CSCI 482', 'CSCI 112')
ON CONFLICT (component, course_id) WHERE course_id IS NOT NULL DO NOTHING;
