-- SSCI 301 (Project Management, 243 CS registrations in Fall 2026) and PSYC 201 (an extract-only code) have no stored
-- component, so no class size reached them and every forecast run suggested no sections. Same rule as seed 025: one
-- lecture size of 60, the default lecture size. Provisional until the doctor confirms (found 2026-12-21 while scoring
-- the Fall 2026 run against registrations).
-- ON CONFLICT DO NOTHING: a size changed later by an admin is never reset by a re-run.
INSERT INTO class_size (component, course_id, size, is_provisional, source_reference)
SELECT 'lecture', c.id, 60, true, 'Default lecture size 60, as seed 025 (2026-12-21: no section count without it); provisional, no number given'
  FROM course c
  JOIN bylaw b ON b.id = c.bylaw_id AND b.code = 'old_cs'
 WHERE c.code IN ('SSCI 301', 'PSYC 201')
ON CONFLICT (component, course_id) WHERE course_id IS NOT NULL DO NOTHING;
