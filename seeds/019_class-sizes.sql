-- class_size: the default class size of each component (BRIEF §6, "Sections and class sizes").
-- Provisional: the doctor has not confirmed them. Lecture 60 (75 only when the advisor asks, not
-- modelled), tutorial 30, computing lab 30, physics and circuits labs 15.
--
-- ON CONFLICT DO NOTHING: a size an admin or the team changed later is never reset by a re-run.
-- Per-course overrides are not seeded; add them as rows with a course_id.
INSERT INTO class_size (component, size, is_provisional, source_reference)
VALUES
  ('lecture', 60, true, 'Team decision, provisional until the doctor confirms (BRIEF §6)'),
  ('tutorial', 30, true, 'Team decision, provisional until the doctor confirms (BRIEF §6)'),
  ('computing_lab', 30, true, 'Team decision, provisional until the doctor confirms (BRIEF §6)'),
  ('physics_circuits_lab', 15, true, 'Team decision, provisional until the doctor confirms (BRIEF §6)')
ON CONFLICT (component) WHERE course_id IS NULL DO NOTHING;
