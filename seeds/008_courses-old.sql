-- course (old bylaw, Computer Science, course tables of the old bylaw PDF;
-- 5 extract-only codes (ARTS 201, ARTS 205, PSCI 201, CSCI 482, PSYC 201) so their passed credits count toward
-- standing (Omar, 2026-12-05; BRIEF.md §11 q18);
-- CSCI 112 and 8 more sheet-only codes only from the study-plan workbook, by owner decision;
-- MATH 001 with 0 credits, the course description's "(O CH)", team decision (Omar, 2026-11-28))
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
  ('old_cs', 'HUMA 101', 'Introduction to Logic, Critical Thinking', 2, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'HUMA 102', 'Introduction to Ethics', 1, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'HUMA 103', 'Selected Topics in Humanities & Arts', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'SSCI 101', 'Selected Topics in Egyptian & Arab Heritage', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'SSCI 102', 'Selected Topics in World Cultures & Diversity', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'SSCI 103', 'Selected Topics in Social Sciences', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'COMM 401', 'Internship & Service Learning', 3, true, true, true, 'Old CS bylaw course tables, p.19; counts_toward_registration_cap: team decision (BRIEF.md §6, 2026-11-27), provisional until the doctor confirms (team decision (Omar, 2026-11-28))'),
  ('old_cs', 'NSCI 102', 'Selected Topics in Natural Sciences', 3, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'PHYS 101', 'Physics I', 4, true, true, true, 'Old CS bylaw course tables, p.19'),
  ('old_cs', 'ECEN 101', 'Electric Circuits', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 001', 'Pre-Calculus Mathematics', 0, false, false, true, 'Old CS bylaw course tables, p.20; 0 credits: course descriptions, p.33 ("(O CH)"), team decision (Omar, 2026-11-28)'),
  ('old_cs', 'MATH 111', 'Analytical Geometry & Calculus I', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 201', 'Introduction to Probability & Statistics', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 112', 'Calculus II', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 210', 'Calculus III', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 211', 'Discrete Mathematics', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 203', 'Differential Equations', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'MATH 301', 'Linear Algebra', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 101', 'Computer & Information Skills', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 112', 'Intermediate Programming', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H8:J8; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official'),
  ('old_cs', 'CSCI 102', 'Introduction to Programming', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B8:D8; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin CSCI 201'),
  ('old_cs', 'CSCI 208', 'Analysis Design of Algorithms', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H18:J18; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin CSCI 304'),
  ('old_cs', 'CSCI 305', 'Database Systems', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H28:J28; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin CSCI 404'),
  ('old_cs', 'ECEN 101C', 'Electric Circuits', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B16:D16; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin ECEN 101'),
  ('old_cs', 'ENGL 001', 'Intensive English', 0, false, false, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B6:D6'),
  ('old_cs', 'MATH 100', 'Pre-calculus', 0, false, false, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B7:D7'),
  ('old_cs', 'PHYS 101C', 'Physics I', 4, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H6:J6; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin PHYS 101'),
  ('old_cs', 'SSCI 105', 'Selected Topics in Social Sciences-Project Managemen', 3, true, true, true, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H42:J42; counts_in_gpa: team decision (BRIEF.md §6, 2026-11-27); counts_toward_degree, counts_toward_registration_cap: team decision (Omar, 2026-11-28): workbook codes official, same course as table twin SSCI 301'),
  ('old_cs', 'CSCI 201', 'Introduction to Programming', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 205', 'Introduction to Computer Systems', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 207', 'Fundamentals of Data Structures & Algorithms', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 217', 'Advanced Computer Programming and Concepts', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 221', 'Logic Design', 4, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 304', 'Analysis and Design of Algorithms', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 311', 'Computer Architecture', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 313', 'Software Engineering', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 315', 'Operating Systems', 3, true, true, true, 'Old CS bylaw course tables, p.20'),
  ('old_cs', 'CSCI 322', 'Data Analysis', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
  ('old_cs', 'CSCI 404', 'Database Systems', 3, true, true, true, 'Old CS bylaw course tables, p.21'),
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
  ('old_cs', 'ARTS 201', 'ARTS 201 (title not in the bylaw tables)', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title not in any source; ARTS201 and ARTS-201 (about 500 rows; 34 rows of the plain form show 2 credits)'),
  ('old_cs', 'ARTS 205', 'ARTS 205 (title not in the bylaw tables)', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title not in any source; ARTS205 and ARTS-205 (about 400 rows)'),
  ('old_cs', 'PSCI 201', 'PSCI 201 (title not in the bylaw tables)', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title not in any source; PSCI201 and PSCI-201 (about 120 rows)'),
  ('old_cs', 'CSCI 482', 'CSCI 482 (title not in the bylaw tables)', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title not in any source; CSCI482, lecture 3 + lab 0 (what it is, doctor open question)'),
  ('old_cs', 'PSYC 201', 'PSYC 201 (title not in the bylaw tables)', 3, true, false, true, 'Student extract (ActiveStudentsAllProg_Anonymized.xlsx), code not in the bylaw tables; credits from its Credits column; counts_toward_degree, counts_in_gpa and the cap are provisional (Omar, 2026-12-05): the credits count toward standing, the grade stays out of CGPA until the registrar confirms; title not in any source; PSYC201 and PSYC-201 (about 35 rows)')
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

-- check: 73 courses for the old bylaw, no code with leading/trailing spaces, no NULL flag,
-- the 4 zero-credit old courses with the zero-credit flags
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

  IF course_count <> 73 THEN
    RAISE EXCEPTION 'Expected 73 old_cs courses, found %', course_count;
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
      AND c.code IN ('CSCI 102', 'CSCI 112', 'CSCI 208', 'CSCI 305', 'ECEN 101C', 'PHYS 101C', 'SSCI 105', 'COMM 401', 'CSCI 490')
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

  -- the zero-credit rule (false / false / true): ENGL 100, the workbook's ENGL 001 and MATH 100,
  -- and MATH 001 (0 credits, team decision (Omar, 2026-11-28))
  IF (
    SELECT count(*) FROM course c JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
      AND c.code IN ('ENGL 100', 'ENGL 001', 'MATH 100', 'MATH 001')
      AND c.credits = 0
      AND NOT c.counts_toward_degree
      AND NOT c.counts_in_gpa
      AND c.counts_toward_registration_cap
  ) <> 4 THEN
    RAISE EXCEPTION 'Expected ENGL 100, ENGL 001, MATH 100 and MATH 001 with 0 credits and false / false / true';
  END IF;
END $$;
