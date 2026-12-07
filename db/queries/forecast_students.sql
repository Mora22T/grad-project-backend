-- Purpose: Retrieve the Computer Science students (program code 'CS', any bylaw) with bylaw pass criteria and matched
--   baseline plan template id.
-- Parameters: None.
-- Filter: only students whose program code is 'CS' (any bylaw); students with program_id NULL and AI, BMD and CSEC
--   students are left out (Omar, 2026-10-18: "Computer Science only").
-- Null track (Omar, 2026-12-05): before the track electives (Year 3 Spring / Year 4 Fall) every student shares one
--   sheet, so a student with no track matches the General template of their bylaw and program. plan_template_id is
--   still picked by english_path and math_path. A student who has chosen a track keeps that track's sheet.
-- Missing paths (doctor meeting, 2026-12-07: every student has a plan): no English evidence matches english_1 and no
--   math evidence matches calculus_1 (assumption: exempt or transferred past the first course).
-- Graduated and transferred students (student.status) are left out (Omar, 2026-12-01).
-- Returns:
--   student_id (bigint)
--   university_id (varchar)
--   cohort_year (integer)
--   bylaw_id (bigint)
--   bylaw_code (varchar)
--   pass_percentage (numeric)
--   final_exam_min_percentage (numeric)
--   graduation_credits (integer)
--   program_id (bigint)
--   track_id (bigint)
--   english_path (varchar)
--   math_path (varchar)
--   plan_template_id (bigint)
-- Ordering: Ordered by student_id ascending (s.id).

SELECT
  s.id AS student_id,
  s.university_id,
  s.cohort_year,
  s.bylaw_id,
  b.code AS bylaw_code,
  b.pass_percentage,
  b.final_exam_min_percentage,
  b.graduation_credits,
  s.program_id,
  s.track_id,
  s.english_path,
  s.math_path,
  pt.id AS plan_template_id
FROM student s
JOIN bylaw b ON b.id = s.bylaw_id
JOIN program p ON p.id = s.program_id AND p.code = 'CS'
LEFT JOIN track gt ON gt.program_id = s.program_id AND gt.code = 'general'
LEFT JOIN plan_template pt ON pt.bylaw_id = s.bylaw_id
  AND pt.track_id = COALESCE(s.track_id, gt.id)
  AND pt.english_path = COALESCE(s.english_path, 'english_1')
  AND pt.math_path = COALESCE(s.math_path, 'calculus_1')
WHERE s.status = 'active'
ORDER BY s.id;
