-- English courses: at most 25 seats in one section (Omar, 2026-12-21). Every ENGL course of both bylaws, lecture component.
-- ON CONFLICT DO NOTHING: a size changed later by an admin is never reset by a re-run.
INSERT INTO class_size (component, course_id, size, is_provisional, source_reference)
SELECT 'lecture', c.id, 25, false, 'Omar, 2026-12-21: all English courses have at most 25 seats per section'
  FROM course c
 WHERE c.code LIKE 'ENGL %'
ON CONFLICT (component, course_id) WHERE course_id IS NOT NULL DO NOTHING;
