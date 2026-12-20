-- Courses that fill a category slot of the old-bylaw sheets (2026-12-21). Only what the data supports is seeded:
-- HUMA 103 "Selected Topics in Humanities & Arts" is never passed under its own code (0 students) while ARTS 201
-- (511 students) and ARTS 205 (303 students) are the humanities-and-arts courses students take (extract-only codes,
-- seeds 017/#90). The SSCI and NSCI "Selected Topics" slots and the PSCI 201 / PSYC 201 codes are NOT mapped: which
-- social-science course fills which topic slot is not stated in our sources. Provisional until the doctor or the
-- bylaw text confirms the lists. ON CONFLICT DO NOTHING: an admin edit is never reset by a re-run.
INSERT INTO slot_accepted_course (slot_course_id, accepted_course_id, position, is_provisional, source_reference)
SELECT s.id, a.id, v.position, true,
       'data: ' || v.accepted || ' is the course students take for ' || v.slot || ' (0 passed under its own code); to be confirmed against the bylaw text'
  FROM (VALUES ('HUMA 103', 'ARTS 201', 1), ('HUMA 103', 'ARTS 205', 2)) AS v(slot, accepted, position)
  JOIN bylaw b ON b.code = 'old_cs'
  JOIN course s ON s.bylaw_id = b.id AND s.code = v.slot
  JOIN course a ON a.bylaw_id = b.id AND a.code = v.accepted
ON CONFLICT (slot_course_id, accepted_course_id) DO NOTHING;
