-- Per-course class sizes (seats in one section) given by Omar on 2026-12-20: senior project 270 seats, internship
-- 200 seats. Senior project = CSCI 495 and CSCI 496; internship = CSCI 490 and COMM 401 (old bylaw). Confirmed by Omar
-- the same day: the numbers are seats per section, not a forecast of how many students will register.
-- ON CONFLICT DO NOTHING: a size changed later by an admin is never reset by a re-run.
INSERT INTO class_size (component, course_id, size, is_provisional, source_reference)
SELECT 'lecture', c.id, v.size, false, 'Omar, 2026-12-20: senior project 270 seats, internship 200 seats'
  FROM (VALUES ('CSCI 495', 270), ('CSCI 496', 270), ('CSCI 490', 200), ('COMM 401', 200)) AS v(code, size)
  JOIN course c ON c.code = v.code
  JOIN bylaw b ON b.id = c.bylaw_id AND b.code = 'old_cs'
ON CONFLICT (component, course_id) WHERE course_id IS NOT NULL DO NOTHING;
