-- course (old bylaw, Computer Science, course tables of the old bylaw PDF;
-- 5 extract-only codes (ARTS 201, ARTS 205, PSCI 201, CSCI 482, PSYC 201) so their passed credits count toward
-- standing (Omar, 2026-12-05; BRIEF.md §11 q18);
-- CSCI 112 and 8 more sheet-only codes only from the study-plan workbook, by owner decision;
-- the table codes CSCI 201, CSCI 304, CSCI 404, PHYS 101 and ECEN 101 are not courses: each is one course with the
-- sheet code CSCI 102, CSCI 208, CSCI 305, PHYS 101C or ECEN 101C and is stored under the sheet code, team decision
-- (Omar, 2026-11-28); so is MATH 001, stored as MATH 100 (0 credits, the course description's "(O CH)": team
-- decision (Omar, 2026-11-28); one course: team decision (Omar, 2026-11-29)); the table-code rows are deleted, team
-- decision (Omar, 2026-12-05))

-- Project Management (Omar, 2026-12-21, he took it as SSCI 301): the old-bylaw course is SSCI 301, not the workbook's
-- SSCI 105. On a database seeded before, the course is renamed in place (id kept, so enrollments, plan slots and the
-- pool entry follow). Skipped when an old_cs SSCI 301 already exists. On a fresh database it does nothing.
UPDATE course c SET code = 'SSCI 301', updated_at = now()
  FROM bylaw b
 WHERE b.id = c.bylaw_id AND b.code = 'old_cs' AND c.code = 'SSCI 105'
   AND NOT EXISTS (SELECT 1 FROM course x WHERE x.bylaw_id = c.bylaw_id AND x.code = 'SSCI 301');

-- Same-course pairs. On a database seeded before, everything the seeds wrote on a table code moves to its sheet code
-- (requisites and components keep their ids) and the table-code course is deleted. It runs here, before the course
-- upsert, because 009 and 016 run after this file and a course cannot be deleted while a row points at it.
-- On a fresh database the table codes do not exist and every step below does nothing.
-- Student records are never moved by a seed: rows on a table code in enrollment (or any table that is not seed
-- data) stop this file before anything is changed, and the message says what to do.
DO $$
DECLARE
  pair_codes text[] := ARRAY['CSCI 201', 'CSCI 304', 'CSCI 404', 'PHYS 101', 'ECEN 101', 'MATH 001'];
  enrollment_list text;
  other_list text;
  msg text;
BEGIN
  WITH twin AS (
    SELECT c.id, c.code
    FROM course c
    JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs' AND c.code = ANY (pair_codes)
  ),
  refs (table_name, code, n) AS (
    SELECT 'enrollment', t.code, count(*) FROM enrollment x JOIN twin t ON t.id = x.course_id GROUP BY t.code
    UNION ALL
    SELECT 'offering_decision', t.code, count(*) FROM offering_decision x JOIN twin t ON t.id = x.course_id GROUP BY t.code
    UNION ALL
    SELECT 'offering_forecast', t.code, count(*) FROM offering_forecast x JOIN twin t ON t.id = x.course_id GROUP BY t.code
    UNION ALL
    SELECT 'class_size', t.code, count(*) FROM class_size x JOIN twin t ON t.id = x.course_id GROUP BY t.code
    UNION ALL
    SELECT 'plan_slot', t.code, count(*) FROM plan_slot x JOIN twin t ON t.id = x.course_id GROUP BY t.code
    UNION ALL
    SELECT 'elective_pool_course', t.code, count(*) FROM elective_pool_course x JOIN twin t ON t.id = x.course_id GROUP BY t.code
    UNION ALL
    SELECT 'course_equivalence', t.code, count(*) FROM course_equivalence x
      JOIN twin t ON t.id IN (x.old_course_id, x.new_course_id) GROUP BY t.code
  )
  SELECT
    string_agg(code || ' ' || n, ', ' ORDER BY array_position(pair_codes, code))
      FILTER (WHERE table_name = 'enrollment'),
    string_agg(table_name || ': ' || code || ' ' || n, ', ' ORDER BY table_name, array_position(pair_codes, code))
      FILTER (WHERE table_name <> 'enrollment')
  INTO enrollment_list, other_list
  FROM refs;

  IF enrollment_list IS NOT NULL OR other_list IS NOT NULL THEN
    msg := 'Seed 008 stopped; nothing in 008 was changed. Rows on old_cs codes that this seed removes (one course under the sheet code: team decision (Omar, 2026-11-28); table codes deleted: team decision (Omar, 2026-12-05)): '
      || concat_ws('; ', 'enrollment: ' || enrollment_list, other_list) || '.'
      || E'
The seed never moves student records. Run these steps once on this database:';
    IF other_list IS NOT NULL THEN
      msg := msg || E'
  First move these to the sheet code or delete them by hand (they are not import data); step 2 does not cover them.';
    END IF;
    msg := msg
      || E'
  1. Back up:  pg_dump -Fc -d <database> -f <database>_before_pairs.dump'
      || E'
  2. Delete the enrollment rows on the old codes (psql, one statement):'
      || E'
     DELETE FROM enrollment WHERE course_id IN (SELECT c.id FROM course c JOIN bylaw b ON b.id = c.bylaw_id WHERE b.code = ''old_cs'' AND c.code IN (''CSCI 201'', ''CSCI 304'', ''CSCI 404'', ''PHYS 101'', ''ECEN 101'', ''MATH 001''));'
      || E'
  3. npm run db:seed'
      || E'
  4. npm run db:import -- --again   (the loader now reads these codes as CSCI 102, CSCI 208, CSCI 305, PHYS 101C, ECEN 101C, MATH 100 for old_cs students)'
      || E'
Seeds 001-007 of this run are already applied; step 3 re-runs them safely.';
    RAISE EXCEPTION '%', msg;
  END IF;
END $$;

-- Team decision (Omar, 2026-11-28): five table readings are replaced by the track-image course.
-- On a database seeded before, the old row is re-linked in place (its id is kept) so that the
-- upsert in 009 finds it and refreshes its source_reference instead of inserting a second row.
-- A row is re-linked only if the target does not already hold the new course in group 1.
-- (Moved from 009: it must run before the pair re-link below, so that CSCI 415 -> CSCI 304 becomes
-- CSCI 419, and before the table-code courses are deleted.)
WITH v (course_code, old_required_code, new_required_code) AS (
  VALUES
  ('CSCI 313', 'CSCI 207', 'CSCI 217'),
  ('CSCI 404', 'CSCI 313', 'CSCI 217'),
  ('CSCI 415', 'CSCI 304', 'CSCI 419'),
  ('CSCI 471', 'CSCI 304', 'CSCI 208'),
  ('CSCI 479', 'CSCI 201', 'CSCI 102')
),
x AS (
  SELECT c.id AS course_id, oc.id AS old_required_id, nc.id AS new_required_id
  FROM v
  JOIN bylaw b ON b.code = 'old_cs'
  JOIN course c ON c.bylaw_id = b.id AND c.code = v.course_code
  JOIN course oc ON oc.bylaw_id = b.id AND oc.code = v.old_required_code
  JOIN course nc ON nc.bylaw_id = b.id AND nc.code = v.new_required_code
)
UPDATE requisite r SET
  required_course_id = x.new_required_id,
  updated_at = now()
FROM x
WHERE r.course_id = x.course_id
  AND r.group_number = 1
  AND r.requisite_type = 'course'
  AND r.required_course_id = x.old_required_id
  AND NOT EXISTS (
    SELECT 1 FROM requisite r2
    WHERE r2.course_id = x.course_id
      AND r2.group_number = 1
      AND r2.requisite_type = 'course'
      AND r2.required_course_id = x.new_required_id
  );

-- Team decision (Omar, 2026-11-28, BRIEF.md §6): a same-course pair is stored once, under the sheet code, and
-- requisites point at the sheet code: 304 -> 208, 404 -> 305, 201 -> 102, PHYS 101 -> PHYS 101C, ECEN 101 -> ECEN 101C.
-- Students pass the sheet codes (CSCI 208: 925 enrollments, CSCI 304: 5), so a requisite on the table code could never
-- be met and CSCI 221, 315, 417, 419, 451, 461, 464, 472 got no demand. On a database seeded before, a row on the
-- table code is re-linked in place (id kept); if the sheet-code row already exists in the same group, the table-code
-- row is deleted. Runs after the five re-links above, which still read the table codes.
-- (Moved from 009, unchanged: it must run before the table-code courses are deleted below.)
WITH m (twin_code, sheet_code) AS (
  VALUES
  ('CSCI 304', 'CSCI 208'),
  ('CSCI 404', 'CSCI 305'),
  ('CSCI 201', 'CSCI 102'),
  ('PHYS 101', 'PHYS 101C'),
  ('ECEN 101', 'ECEN 101C')
),
pair AS (
  SELECT t.id AS twin_id, s.id AS sheet_id
  FROM m
  JOIN bylaw b ON b.code = 'old_cs'
  JOIN course t ON t.bylaw_id = b.id AND t.code = m.twin_code
  JOIN course s ON s.bylaw_id = b.id AND s.code = m.sheet_code
),
dup AS (
  DELETE FROM requisite r
  USING pair
  WHERE r.required_course_id = pair.twin_id
    AND EXISTS (
      SELECT 1 FROM requisite o
      WHERE o.course_id = r.course_id
        AND o.group_number = r.group_number
        AND o.requisite_type = r.requisite_type
        AND o.required_course_id = pair.sheet_id
    )
  RETURNING r.id
)
UPDATE requisite r
SET required_course_id = pair.sheet_id, updated_at = now()
FROM pair
WHERE r.required_course_id = pair.twin_id
  AND r.id NOT IN (SELECT id FROM dup);

-- The 4 rows the seeds wrote on a table code as OWNER are the same rows as on its sheet code (the course table and
-- the workbook print the same prerequisite): delete them, only where the sheet code holds the identical row.
WITH v (twin_code, required_code, sheet_code) AS (
  VALUES
  ('ECEN 101', 'PHYS 101C', 'ECEN 101C'),
  ('CSCI 304', 'CSCI 207', 'CSCI 208'),
  ('CSCI 304', 'MATH 211', 'CSCI 208'),
  ('CSCI 404', 'CSCI 217', 'CSCI 305')
),
x AS (
  SELECT t.id AS twin_id, rq.id AS required_id, s.id AS sheet_id
  FROM v
  JOIN bylaw b ON b.code = 'old_cs'
  JOIN course t ON t.bylaw_id = b.id AND t.code = v.twin_code
  JOIN course rq ON rq.bylaw_id = b.id AND rq.code = v.required_code
  JOIN course s ON s.bylaw_id = b.id AND s.code = v.sheet_code
)
DELETE FROM requisite r
USING x
WHERE r.course_id = x.twin_id
  AND r.group_number = 1
  AND r.requisite_type = 'course'
  AND r.required_course_id = x.required_id
  AND EXISTS (
    SELECT 1 FROM requisite o
    WHERE o.course_id = x.sheet_id
      AND o.group_number = 1
      AND o.requisite_type = 'course'
      AND o.required_course_id = x.required_id
  );

-- The 13 components the seeds wrote on a table code (016, printed hours of the course tables) move to the sheet code
-- in place (ids kept). Only the seeded values move; an admin-edited or admin-added component stays and stops the
-- file in the check below.
WITH v (twin_code, component_type, weekly_contact_hours, lab_kind, sheet_code) AS (
  VALUES
  ('PHYS 101', 'lecture', 3::numeric, NULL::text, 'PHYS 101C'),
  ('PHYS 101', 'tutorial', 1, NULL, 'PHYS 101C'),
  ('PHYS 101', 'lab', 1.5, 'physics_circuits', 'PHYS 101C'),
  ('ECEN 101', 'lecture', 2.5, NULL, 'ECEN 101C'),
  ('ECEN 101', 'tutorial', 1, NULL, 'ECEN 101C'),
  ('CSCI 201', 'lecture', 2, NULL, 'CSCI 102'),
  ('CSCI 201', 'lab', 3, 'computing', 'CSCI 102'),
  ('CSCI 304', 'lecture', 2, NULL, 'CSCI 208'),
  ('CSCI 304', 'tutorial', 2, NULL, 'CSCI 208'),
  ('CSCI 404', 'lecture', 2, NULL, 'CSCI 305'),
  ('CSCI 404', 'lab', 2, 'computing', 'CSCI 305'),
  ('MATH 001', 'lecture', 2, NULL, 'MATH 100'),
  ('MATH 001', 'tutorial', 2, NULL, 'MATH 100')
),
x AS (
  SELECT t.id AS twin_id, s.id AS sheet_id, v.component_type, v.weekly_contact_hours, v.lab_kind
  FROM v
  JOIN bylaw b ON b.code = 'old_cs'
  JOIN course t ON t.bylaw_id = b.id AND t.code = v.twin_code
  JOIN course s ON s.bylaw_id = b.id AND s.code = v.sheet_code
)
UPDATE course_component cc SET
  course_id = x.sheet_id,
  updated_at = now()
FROM x
WHERE cc.course_id = x.twin_id
  AND cc.component_type = x.component_type
  AND cc.weekly_contact_hours = x.weekly_contact_hours
  AND cc.lab_kind IS NOT DISTINCT FROM x.lab_kind
  AND NOT EXISTS (
    SELECT 1 FROM course_component s
    WHERE s.course_id = x.sheet_id AND s.component_type = x.component_type
  );

-- Anything still on a table code was not written by the seeds (an admin edit): stop instead of deleting it.
DO $$
DECLARE
  pair_codes text[] := ARRAY['CSCI 201', 'CSCI 304', 'CSCI 404', 'PHYS 101', 'ECEN 101', 'MATH 001'];
  leftover text;
BEGIN
  WITH twin AS (
    SELECT c.id, c.code
    FROM course c
    JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs' AND c.code = ANY (pair_codes)
  ),
  rows_left (code, table_name, n) AS (
    SELECT t.code, 'requisite', count(*) FROM requisite r
      JOIN twin t ON t.id IN (r.course_id, r.required_course_id) GROUP BY t.code
    UNION ALL
    SELECT t.code, 'course_component', count(*) FROM course_component cc
      JOIN twin t ON t.id = cc.course_id GROUP BY t.code
  )
  SELECT string_agg(code || ': ' || n || ' ' || table_name, ', ' ORDER BY array_position(pair_codes, code), table_name)
  INTO leftover
  FROM rows_left;

  IF leftover IS NOT NULL THEN
    RAISE EXCEPTION 'Seed 008 stopped; nothing in 008 was changed. Rows on old_cs codes that this seed removes were not written by the seeds (admin edit): %. Move them to the sheet code (CSCI 102, CSCI 208, CSCI 305, PHYS 101C, ECEN 101C, MATH 100) or delete them by hand, then run npm run db:seed again.',
      leftover;
  END IF;
END $$;

-- Nothing points at the table-code courses any more: delete them. A row missed above still raises a foreign key
-- error (ON DELETE RESTRICT) and rolls back this file.
DELETE FROM course c
USING bylaw b
WHERE b.id = c.bylaw_id
  AND b.code = 'old_cs'
  AND c.code IN ('CSCI 201', 'CSCI 304', 'CSCI 404', 'PHYS 101', 'ECEN 101', 'MATH 001');

INSERT INTO course (
  bylaw_id,
  code,
  title,
  credits,
  counts_toward_degree,
  counts_in_gpa,
  counts_toward_registration_cap,
  source_reference
)
SELECT
  b.id,
  v.code,
  v.title,
  v.credits,
  v.counts_toward_degree,
  v.counts_in_gpa,
  v.counts_toward_registration_cap,
  v.source_reference
FROM (VALUES
  ('old_cs', 'ENGL 100', 'Intensive English', 0, false, false, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'ENGL 101', 'English 101', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'ENGL 102', 'English 102', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'ENGL 201', 'Writing Skills', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'ENGL 202', 'Communication & Presentation Skills', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'HUMA 101', 'Introduction to Scientific and Critical Thinking', 2, true, true, true, 'Old CS bylaw course tables, p.19; title from the Fall 2026 class schedule, which lists it as HUMA001/101 "Intro. to Scientific & Critical Thinking" (screenshot from Omar, 2026-12-21)'),
  ('old_cs', 'HUMA 102', 'Introduction to Ethics', 1, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'HUMA 103', 'Selected Topics in Humanities & Arts', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'SSCI 101', 'Selected Topics in Egyptian & Arab Heritage', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'SSCI 102', 'Selected Topics in World Cultures & Diversity', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'SSCI 103', 'Selected Topics in Social Sciences', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'COMM 401', 'Internship & Service Learning', 3, true, true, true, 'Old CS bylaw course tables, p.19; counts_toward_registration_cap: team decision (BRIEF.md §6, 2026-11-27), provisional until the doctor confirms (team decision (Omar, 2026-11-28))'),
  ('old_cs', 'NSCI 102', 'Selected Topics in Natural Sciences', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'MATH 111', 'Analytical Geometry & Calculus I', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 201', 'Introduction to Probability & Statistics', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 112', 'Calculus II', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 210', 'Calculus III', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 211', 'Discrete Mathematics', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 203', 'Differential Equations', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 301', 'Linear Algebra', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 101', 'Computer & Information Skills', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 112', 'Intermediate Programming', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H8:J8; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official'),
  ('old_cs', 'CSCI 102', 'Introduction to Programming', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B8:D8; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin CSCI 201; one course with the old course table''s CSCI 201 (p.20), stored under the sheet code: team decision (Omar, 2026-11-28); table code deleted: team decision (Omar, 2026-12-05)'),
  ('old_cs', 'CSCI 208', 'Analysis Design of Algorithms', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H18:J18; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin CSCI 304; one course with the old course table''s CSCI 304 (p.20), stored under the sheet code: team decision (Omar, 2026-11-28); table code deleted: team decision (Omar, 2026-12-05)'),
  ('old_cs', 'CSCI 305', 'Database Systems', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H28:J28; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin CSCI 404; one course with the old course table''s CSCI 404 (p.21), stored under the sheet code: team decision (Omar, 2026-11-28); table code deleted: team decision (Omar, 2026-12-05)'),
  ('old_cs', 'ECEN 101C', 'Electric Circuits', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B16:D16; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin ECEN 101; one course with the old course table''s ECEN 101 (p.20), stored under the sheet code: team decision (Omar, 2026-11-28); table code deleted: team decision (Omar, 2026-12-05)'),
  ('old_cs', 'ENGL 001', 'Intensive English', 0, false, false, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B6:D6'),
  ('old_cs', 'MATH 100', 'Pre-calculus', 0, false, false, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B7:D7; same course as the old course table''s MATH 001 (p.20; 0 credits: course descriptions p.33 "(O CH)"), stored under the sheet code: team decision (Omar, 2026-11-29; BRIEF.md:151); table code deleted: team decision (Omar, 2026-12-05)'),
  ('old_cs', 'PHYS 101C', 'Physics I', 4, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H6:J6; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin PHYS 101; one course with the old course table''s PHYS 101 (p.19), stored under the sheet code: team decision (Omar, 2026-11-28); table code deleted: team decision (Omar, 2026-12-05)'),
  ('old_cs', 'SSCI 301', 'Project Management', 3, true, true, true, 'Student extract and track images: old-bylaw students register SSCI 301 Project Management (Omar, 2026-12-21: he took it as SSCI 301); the study-plan workbook calls it SSCI 105 "Selected Topics in Social Sciences-Project Management" (sheet Science_Intensive_Media, H42:J42); counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 205', 'Introduction to Computer Systems', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 207', 'Fundamentals of Data Structures & Algorithms', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 217', 'Advanced Computer Programming and Concepts', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 221', 'Logic Design', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 311', 'Computer Architecture', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 313', 'Software Engineering', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 315', 'Operating Systems', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 322', 'Data Analysis', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 415', 'Compiler Design', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 417', 'Machine Intelligence', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 419', 'Theory of Computing', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 463', 'Introduction to Computer Networks', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 490', 'Industrial/Research Training', 2, true, true, true, 'Old CS bylaw course tables, p.21; counts_toward_registration_cap: team decision (BRIEF.md §6, 2026-11-27), provisional until the doctor confirms (team decision (Omar, 2026-11-28))'),
  ('old_cs', 'CSCI 495', 'Senior Project I', 2, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 496', 'Senior Project II', 2, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 451', 'Digital Image Processing', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 452', '3D Computer Graphics and Visualization', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 455', 'Computer Vision Systems', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 456', 'Interactive Multimedia Systems', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 457', 'Mixed and Augmented Reality', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 458', 'Serious Computer Games', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 461', 'Introduction to Big Data', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 462', 'Computational Intelligence', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 464', 'Numerical Methods & Math Precision', 3, true, true, true, 'Old CS bylaw course tables, p.22'),
  ('old_cs', 'CSCI 465', 'Introduction to Parallel Computing', 3, true, true, true, 'Old CS bylaw course tables, p.22'),
  ('old_cs', 'CSCI 467', 'Data Mining and Analytics', 3, true, true, true, 'Old CS bylaw course tables, p.22'),
  ('old_cs', 'CSCI 471', 'Introduction to Bioinformatics', 3, true, true, true, 'Old CS bylaw course tables, p.22'),
  ('old_cs', 'CSCI 472', 'Signal Processing', 3, true, true, true, 'Old CS bylaw course tables, p.22'),
  ('old_cs', 'CSCI 475', 'Embedded Real-Time Systems', 3, true, true, true, 'Old CS bylaw course tables, p.22'),
  ('old_cs', 'CSCI 479', 'Selected Topics in Computer Science (Intermediate Programming)', 3, true, true, true, 'Old CS bylaw course tables, p.22'),
  ('old_cs', 'CSCI 459', 'Selected Topics in Media Informatics', 3, true, true, true, 'Old CS bylaw course tables, pp.22-23'),
  ('old_cs', 'CSCI 469', 'Selected Topics in Big Data and Data Science', 3, true, true, true, 'Old CS bylaw course tables, p.23'),
  ('old_cs', 'ARTS 201', 'Introduction to Photography', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title from Omar (2026-12-21), not from a catalogue; ARTS201 and ARTS-201 (about 500 rows; 34 rows of the plain form show 2 credits)'),
  ('old_cs', 'ARTS 205', 'Music Theory', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title from Omar (2026-12-21), not from a catalogue; ARTS205 and ARTS-205 (about 400 rows)'),
  ('old_cs', 'PSCI 201', 'Introduction to Political Science', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title from Omar (2026-12-21), not from a catalogue; PSCI201 and PSCI-201 (about 120 rows)'),
  ('old_cs', 'CSCI 482', 'Information and Cyber Security', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title from Omar (2026-12-21), not from a catalogue; CSCI482, lecture 3 + lab 0 (what it is, doctor open question)'),
  ('old_cs', 'PSYC 201', 'Introduction to Psychology', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title from Omar (2026-12-21), not from a catalogue; PSYC201 and PSYC-201 (about 35 rows)')
) AS v (bylaw_code, code, title, credits, counts_toward_degree, counts_in_gpa, counts_toward_registration_cap, source_reference)
JOIN bylaw b ON b.code = v.bylaw_code
ON CONFLICT (bylaw_id, code) DO UPDATE SET
  title = EXCLUDED.title,
  credits = EXCLUDED.credits,
  counts_toward_degree = EXCLUDED.counts_toward_degree,
  counts_in_gpa = EXCLUDED.counts_in_gpa,
  counts_toward_registration_cap = EXCLUDED.counts_toward_registration_cap,
  source_reference = EXCLUDED.source_reference,
  min_students_to_open = NULL,
  max_attempts = NULL,
  updated_at = now();

-- check: 67 courses for the old bylaw, no code with leading/trailing spaces, no NULL flag,
-- the 4 zero-credit old courses with the zero-credit flags; the 5 table codes of the same-course
-- pairs are not old_cs courses, and bylaw_2025 keeps its own PHYS 101
DO $$
DECLARE
  course_count integer;
  bad_code_count integer;
BEGIN
  SELECT count(*) INTO course_count
  FROM course c
  JOIN bylaw b ON b.id = c.bylaw_id
  WHERE b.code = 'old_cs';

  SELECT count(*) INTO bad_code_count
  FROM course c
  JOIN bylaw b ON b.id = c.bylaw_id
  WHERE b.code = 'old_cs'
    AND c.code <> btrim(c.code);

  IF course_count <> 67 THEN
    RAISE EXCEPTION 'Expected 67 old_cs courses, found %', course_count;
  END IF;

  IF EXISTS (
    SELECT 1 FROM course c JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
      AND c.code IN ('CSCI 201', 'CSCI 304', 'CSCI 404', 'PHYS 101', 'ECEN 101', 'MATH 001')
  ) THEN
    RAISE EXCEPTION 'CSCI 201, CSCI 304, CSCI 404, PHYS 101, ECEN 101 and MATH 001 must not be old_cs courses (stored under the sheet code, team decision (Omar, 2026-11-28; MATH 001: 2026-11-29))';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM course c JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'bylaw_2025' AND c.code = 'PHYS 101'
  ) THEN
    RAISE EXCEPTION 'Expected the bylaw_2025 course PHYS 101 to stay';
  END IF;

  IF bad_code_count > 0 THEN
    RAISE EXCEPTION '% old_cs course codes have leading or trailing spaces', bad_code_count;
  END IF;

  -- every flag is stated for every old course: counts_in_gpa of the 7 sheet-only codes and the
  -- registration cap of COMM 401 and CSCI 490 by team decision (BRIEF.md §6, 2026-11-27; the cap
  -- provisional until the doctor confirms, Omar 2026-11-28); the 2 other flags of the 7 sheet-only
  -- codes by team decision (Omar, 2026-11-28)
  IF EXISTS (
    SELECT 1 FROM course c JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
      AND (c.counts_toward_degree IS NULL OR c.counts_in_gpa IS NULL OR c.counts_toward_registration_cap IS NULL)
  ) THEN
    RAISE EXCEPTION 'An old_cs course has a NULL counts_toward_degree, counts_in_gpa, or counts_toward_registration_cap';
  END IF;

  IF (
    SELECT count(*) FROM course c JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
      AND c.code IN ('CSCI 102', 'CSCI 112', 'CSCI 208', 'CSCI 305', 'ECEN 101C', 'PHYS 101C', 'SSCI 301', 'COMM 401', 'CSCI 490')
      AND c.counts_toward_degree
      AND c.counts_in_gpa
      AND c.counts_toward_registration_cap
  ) <> 9 THEN
    RAISE EXCEPTION 'Expected the 7 sheet-only old_cs courses, COMM 401, and CSCI 490 with all three flags true';
  END IF;

  -- the 5 extract-only codes: 3 credits, count toward degree and the cap, not in CGPA (provisional)
  IF (
    SELECT count(*) FROM course c JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
      AND c.code IN ('ARTS 201', 'ARTS 205', 'PSCI 201', 'CSCI 482', 'PSYC 201')
      AND c.credits = 3
      AND c.counts_toward_degree
      AND NOT c.counts_in_gpa
      AND c.counts_toward_registration_cap
  ) <> 5 THEN
    RAISE EXCEPTION 'Expected ARTS 201, ARTS 205, PSCI 201, CSCI 482 and PSYC 201 with 3 credits and true / false / true';
  END IF;

  -- the zero-credit rule (false / false / true): ENGL 100, the workbook's ENGL 001 and MATH 100 (which is also
  -- the table's MATH 001, 0 credits, team decision (Omar, 2026-11-28))
  IF (
    SELECT count(*) FROM course c JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
      AND c.code IN ('ENGL 100', 'ENGL 001', 'MATH 100')
      AND c.credits = 0
      AND NOT c.counts_toward_degree
      AND NOT c.counts_in_gpa
      AND c.counts_toward_registration_cap
  ) <> 3 THEN
    RAISE EXCEPTION 'Expected ENGL 100, ENGL 001 and MATH 100 with 0 credits and false / false / true';
  END IF;
END $$;
