-- requisite (old bylaw, Prerequisite column of the old course tables;
-- CSCI 207 -> CSCI 112 and the rows of the sheet-only courses only from the study-plan workbook, by owner decision;
-- CSCI 467 -> CSCI 322 from the track images and the credit minimums below, by team decision 2026-11-27;
-- the track-image prerequisites of team decision (Omar, 2026-11-28): CSCI 313, CSCI 305 and CSCI 404 -> CSCI 217,
-- CSCI 415 -> CSCI 419 and CSCI 311, CSCI 467 -> CSCI 322 and CSCI 305, CSCI 221 -> PHYS 101 (plain, no
-- "or concurrent"), CSCI 471 -> CSCI 208, CSCI 475 -> CSCI 315, CSCI 479 -> CSCI 102; every other table reading
-- stays, because it matches the track images)
-- requisite has no UNIQUE key, so a row is matched on all its data columns:
-- existing matches get their source_reference refreshed, missing rows are inserted.
-- Team decisions (2026-11-27) replace the table's "Senior Standing" on CSCI 490 with a
-- 67-credit minimum (below), so the old standing row is removed from databases seeded before.
DELETE FROM requisite r
USING course c, bylaw b, standing_band sb
WHERE c.id = r.course_id
  AND b.id = c.bylaw_id
  AND b.code = 'old_cs'
  AND c.code = 'CSCI 490'
  AND r.requisite_type = 'standing'
  AND sb.id = r.standing_band_id
  AND sb.bylaw_id = b.id
  AND sb.level = 'senior';

-- Team decision (Omar, 2026-11-28): five table readings are replaced by the track-image course.
-- On a database seeded before, the old row is re-linked in place (its id is kept) so that the
-- upsert below finds it and refreshes its source_reference instead of inserting a second row.
-- A row is re-linked only if the target does not already hold the new course in group 1.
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

WITH v (bylaw_code, course_code, group_number, requisite_type, required_course_code, standing_level, placement_code, source_reference) AS (
  VALUES
  ('old_cs', 'ENGL 102', 1, 'course', 'ENGL 101', NULL, NULL, 'Old CS bylaw course tables, p.19, prerequisite'),
  ('old_cs', 'ENGL 201', 1, 'course', 'ENGL 102', NULL, NULL, 'Old CS bylaw course tables, p.19, prerequisite'),
  ('old_cs', 'ENGL 202', 1, 'course', 'ENGL 201', NULL, NULL, 'Old CS bylaw course tables, p.19, prerequisite'),
  ('old_cs', 'ECEN 101', 1, 'course', 'PHYS 101C', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'MATH 201', 1, 'course', 'MATH 111', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'MATH 112', 1, 'course', 'MATH 111', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'MATH 210', 1, 'course', 'MATH 112', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'MATH 211', 1, 'course', 'MATH 111', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'MATH 203', 1, 'course', 'MATH 112', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'MATH 301', 1, 'course', 'MATH 203', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 112', 1, 'course', 'CSCI 102', NULL, NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, K8, prerequisite'),
  ('old_cs', 'CSCI 208', 1, 'course', 'CSCI 207', NULL, NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, K18, prerequisite'),
  ('old_cs', 'CSCI 208', 1, 'course', 'MATH 211', NULL, NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, K18, prerequisite'),
  ('old_cs', 'CSCI 305', 1, 'course', 'CSCI 217', NULL, NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, K28, prerequisite; track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'ECEN 101C', 1, 'course', 'PHYS 101C', NULL, NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, E16, prerequisite'),
  ('old_cs', 'CSCI 205', 1, 'course', 'CSCI 102', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 207', 1, 'course', 'CSCI 112', NULL, NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, E20, prerequisite'),
  ('old_cs', 'CSCI 217', 1, 'course', 'CSCI 207', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 304', 1, 'course', 'CSCI 207', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 304', 1, 'course', 'MATH 211', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 221', 1, 'course', 'PHYS 101C', NULL, NULL, 'Old CS bylaw course tables, p.20 (without "or concurrent"); course descriptions, p.37; team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 311', 1, 'course', 'CSCI 221', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 313', 1, 'course', 'CSCI 217', NULL, NULL, 'Track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 315', 1, 'course', 'CSCI 311', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 315', 1, 'course', 'CSCI 208', NULL, NULL, 'Old CS bylaw course tables, p.20, prerequisite'),
  ('old_cs', 'CSCI 322', 1, 'course', 'MATH 201', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 404', 1, 'course', 'CSCI 217', NULL, NULL, 'Track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 415', 1, 'course', 'CSCI 311', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite; track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 415', 1, 'course', 'CSCI 419', NULL, NULL, 'Track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 417', 1, 'course', 'CSCI 208', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 419', 1, 'course', 'CSCI 208', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 463', 1, 'course', 'CSCI 207', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 496', 1, 'course', 'CSCI 495', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 451', 1, 'course', 'CSCI 208', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 452', 1, 'course', 'CSCI 451', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 455', 1, 'course', 'CSCI 452', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 456', 1, 'course', 'CSCI 452', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 457', 1, 'course', 'CSCI 452', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 458', 1, 'course', 'CSCI 452', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 461', 1, 'course', 'CSCI 208', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 462', 1, 'course', 'CSCI 417', NULL, NULL, 'Old CS bylaw course tables, p.21, prerequisite'),
  ('old_cs', 'CSCI 464', 1, 'course', 'CSCI 208', NULL, NULL, 'Old CS bylaw course tables, p.22, prerequisite'),
  ('old_cs', 'CSCI 465', 1, 'course', 'CSCI 419', NULL, NULL, 'Old CS bylaw course tables, p.22, prerequisite'),
  ('old_cs', 'CSCI 467', 1, 'course', 'CSCI 322', NULL, NULL, 'Track images (team copy, not in source-files); team decision (Omar, 2026-11-28), replacing CSCI 322 alone (BRIEF.md §6, 2026-11-27)'),
  ('old_cs', 'CSCI 467', 1, 'course', 'CSCI 305', NULL, NULL, 'Track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 471', 1, 'course', 'CSCI 208', NULL, NULL, 'Track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 472', 1, 'course', 'ECEN 101C', NULL, NULL, 'Old CS bylaw course tables, p.22, prerequisite'),
  ('old_cs', 'CSCI 475', 1, 'course', 'CSCI 315', NULL, NULL, 'Old CS bylaw course tables, p.22, prerequisite; team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 479', 1, 'course', 'CSCI 102', NULL, NULL, 'Track images (team copy, not in source-files); team decision (Omar, 2026-11-28)'),
  ('old_cs', 'CSCI 459', 1, 'course', 'CSCI 451', NULL, NULL, 'Old CS bylaw course tables, pp.22-23, prerequisite'),
  ('old_cs', 'CSCI 469', 1, 'course', 'CSCI 461', NULL, NULL, 'Old CS bylaw course tables, p.23, prerequisite')
),
x AS (
  SELECT
    c.id AS course_id,
    v.group_number,
    v.requisite_type,
    rc.id AS required_course_id,
    sb.id AS standing_band_id,
    pl.id AS placement_id,
    v.source_reference
  FROM v
  JOIN bylaw b ON b.code = v.bylaw_code
  JOIN course c ON c.bylaw_id = b.id AND c.code = v.course_code
  LEFT JOIN course rc ON rc.bylaw_id = b.id AND rc.code = v.required_course_code
  LEFT JOIN standing_band sb ON sb.bylaw_id = b.id AND sb.level = v.standing_level
  LEFT JOIN placement pl ON pl.bylaw_id = b.id AND pl.code = v.placement_code
),
updated AS (
  UPDATE requisite r SET
    source_reference = x.source_reference,
    updated_at = now()
  FROM x
  WHERE r.course_id = x.course_id
    AND r.group_number = x.group_number
    AND r.requisite_type = x.requisite_type
    AND r.required_course_id IS NOT DISTINCT FROM x.required_course_id
    AND r.standing_band_id IS NOT DISTINCT FROM x.standing_band_id
    AND r.placement_id IS NOT DISTINCT FROM x.placement_id
  RETURNING r.id
)
INSERT INTO requisite (
  course_id,
  group_number,
  requisite_type,
  required_course_id,
  standing_band_id,
  placement_id,
  source_reference
)
SELECT
  x.course_id,
  x.group_number,
  x.requisite_type,
  x.required_course_id,
  x.standing_band_id,
  x.placement_id,
  x.source_reference
FROM x
WHERE NOT EXISTS (
  SELECT 1 FROM requisite r
  WHERE r.course_id = x.course_id
    AND r.group_number = x.group_number
    AND r.requisite_type = x.requisite_type
    AND r.required_course_id IS NOT DISTINCT FROM x.required_course_id
    AND r.standing_band_id IS NOT DISTINCT FROM x.standing_band_id
    AND r.placement_id IS NOT DISTINCT FROM x.placement_id
);

-- Credit minimums (team decision, 2026-11-27): the internships CSCI 490 and COMM 401 need 67
-- passed credits, the senior projects CSCI 495 and CSCI 496 need 99 (team decision (Omar,
-- 2026-11-28); BRIEF.md §6 said 100). CSCI 496 also keeps CSCI 495 in the same group, so both
-- apply. Same pattern as CSC 493 in 007: match by target/group/type so a re-run corrects the
-- value and its source in place rather than appending a second rule.
WITH v (course_code, min_credits_passed, source_reference) AS (
  VALUES
  ('CSCI 490', 67, 'team decision (BRIEF.md §6, 2026-11-27)'),
  ('COMM 401', 67, 'team decision (BRIEF.md §6, 2026-11-27)'),
  ('CSCI 495', 99, 'team decision (BRIEF.md §6, 2026-11-27); 99 credits: team decision (Omar, 2026-11-28)'),
  ('CSCI 496', 99, 'team decision (BRIEF.md §6, 2026-11-27); 99 credits: team decision (Omar, 2026-11-28)')
),
target AS (
  SELECT c.id AS course_id, v.min_credits_passed, v.source_reference
  FROM v
  JOIN bylaw b ON b.code = 'old_cs'
  JOIN course c ON c.bylaw_id = b.id AND c.code = v.course_code
)
UPDATE requisite r SET
  min_credits_passed = target.min_credits_passed,
  source_reference = target.source_reference,
  updated_at = now()
FROM target
WHERE r.course_id = target.course_id AND r.group_number = 1 AND r.requisite_type = 'credits';

WITH v (course_code, min_credits_passed, source_reference) AS (
  VALUES
  ('CSCI 490', 67, 'team decision (BRIEF.md §6, 2026-11-27)'),
  ('COMM 401', 67, 'team decision (BRIEF.md §6, 2026-11-27)'),
  ('CSCI 495', 99, 'team decision (BRIEF.md §6, 2026-11-27); 99 credits: team decision (Omar, 2026-11-28)'),
  ('CSCI 496', 99, 'team decision (BRIEF.md §6, 2026-11-27); 99 credits: team decision (Omar, 2026-11-28)')
)
INSERT INTO requisite (course_id, group_number, requisite_type, min_credits_passed, source_reference)
SELECT c.id, 1, 'credits', v.min_credits_passed, v.source_reference
FROM v
JOIN bylaw b ON b.code = 'old_cs'
JOIN course c ON c.bylaw_id = b.id AND c.code = v.course_code
WHERE NOT EXISTS (
  SELECT 1 FROM requisite r WHERE r.course_id = c.id
    AND r.group_number = 1 AND r.requisite_type = 'credits'
);

-- check: 55 requisites for the old bylaw (51 course, 0 standing, 0 placement, 4 credits), no duplicates;
-- the 9 courses of team decision (Omar, 2026-11-28) hold exactly their 11 decided rows
DO $$
DECLARE
  total_count integer;
  course_count integer;
  standing_count integer;
  placement_count integer;
  credits_count integer;
  duplicate_count integer;
BEGIN
  SELECT
    count(*),
    count(*) FILTER (WHERE r.requisite_type = 'course'),
    count(*) FILTER (WHERE r.requisite_type = 'standing'),
    count(*) FILTER (WHERE r.requisite_type = 'placement'),
    count(*) FILTER (WHERE r.requisite_type = 'credits')
  INTO total_count, course_count, standing_count, placement_count, credits_count
  FROM requisite r
  JOIN course c ON c.id = r.course_id
  JOIN bylaw b ON b.id = c.bylaw_id
  WHERE b.code = 'old_cs';

  SELECT count(*) INTO duplicate_count
  FROM (
    SELECT 1
    FROM requisite r
    JOIN course c ON c.id = r.course_id
    JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
    GROUP BY r.course_id, r.group_number, r.requisite_type, r.required_course_id, r.standing_band_id, r.placement_id, r.min_credits_passed
    HAVING count(*) > 1
  ) d;

  IF total_count <> 55 OR course_count <> 51 OR standing_count <> 0 OR placement_count <> 0 OR credits_count <> 4 THEN
    RAISE EXCEPTION 'Expected 55 old_cs requisites (51 course, 0 standing, 0 placement, 4 credits), found % (% course, % standing, % placement, % credits)',
      total_count, course_count, standing_count, placement_count, credits_count;
  END IF;

  -- every requisite of these 9 courses must be one of the 11 decided rows, each once
  IF (
    SELECT count(*)
    FROM requisite r
    JOIN course c ON c.id = r.course_id
    JOIN bylaw b ON b.id = c.bylaw_id
    WHERE b.code = 'old_cs'
      AND c.code IN ('CSCI 221', 'CSCI 305', 'CSCI 313', 'CSCI 404', 'CSCI 415', 'CSCI 467', 'CSCI 471', 'CSCI 475', 'CSCI 479')
  ) <> 11 OR (
    SELECT count(DISTINCT e.course_code || '>' || e.required_code)
    FROM requisite r
    JOIN course c ON c.id = r.course_id
    JOIN bylaw b ON b.id = c.bylaw_id
    JOIN course rc ON rc.id = r.required_course_id
    JOIN (VALUES
      ('CSCI 221', 'PHYS 101C'),
      ('CSCI 305', 'CSCI 217'),
      ('CSCI 313', 'CSCI 217'),
      ('CSCI 404', 'CSCI 217'),
      ('CSCI 415', 'CSCI 311'),
      ('CSCI 415', 'CSCI 419'),
      ('CSCI 467', 'CSCI 322'),
      ('CSCI 467', 'CSCI 305'),
      ('CSCI 471', 'CSCI 208'),
      ('CSCI 475', 'CSCI 315'),
      ('CSCI 479', 'CSCI 102')
    ) AS e (course_code, required_code)
      ON e.course_code = c.code AND e.required_code = rc.code
    WHERE b.code = 'old_cs' AND r.group_number = 1 AND r.requisite_type = 'course'
  ) <> 11 THEN
    RAISE EXCEPTION 'Expected the 11 group 1 prerequisites of team decision (Omar, 2026-11-28) and no other row on CSCI 221, 305, 313, 404, 415, 467, 471, 475 and 479';
  END IF;

  IF (
    SELECT count(*)
    FROM requisite r
    JOIN course c ON c.id = r.course_id
    JOIN bylaw b ON b.id = c.bylaw_id
    JOIN (VALUES ('CSCI 490', 67), ('COMM 401', 67), ('CSCI 495', 99), ('CSCI 496', 99))
      AS e (course_code, min_credits_passed)
      ON e.course_code = c.code AND e.min_credits_passed = r.min_credits_passed
    WHERE b.code = 'old_cs' AND r.group_number = 1 AND r.requisite_type = 'credits'
  ) <> 4 THEN
    RAISE EXCEPTION 'Expected group 1 credit minimums CSCI 490 67, COMM 401 67, CSCI 495 99 and CSCI 496 99, once each';
  END IF;

  IF duplicate_count > 0 THEN
    RAISE EXCEPTION '% old_cs requisites are duplicated', duplicate_count;
  END IF;
END $$;
