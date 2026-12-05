-- plan_slot (the 8 old study-plan sheets of CS-StudyPlan_Sep 24.xlsx; owner decision 2026-10-15)
-- One row per filled box: a course of the old bylaw, the track's Technical Elective pool, or the "XXXX XXX"
-- gen-ed box ("Elective HUMA, SSCI or NSCI"), which takes the pool "General education elective" (no track;
-- team decision (Omar, 2026-11-28)). Position = the printed "#", or the box's order in its term where no "#"
-- is printed. Upsert on the slot's UNIQUE key.
-- Science_ENGL1_Media and Math_ENGL1_Media print NSCI 102 twice (B30 and B43): one slot is kept, B30 (Year 3 Fall
-- #4, where the Big Data sheet of the pair has it); B43 (Year 4 Fall #6, the cell where the Big Data sheet prints
-- "XXXX XXX") gets no slot and is deleted from databases seeded before (team decision (Omar, 2026-11-28)).
-- Then the 4 general templates (team decision, Omar, 2026-11-28; data gap old_general_track_big_data_copy):
-- each is the Big Data sheet of its english/math pair, slot by slot, with CSCI 461 (Year 3 Spring), CSCI 467
-- (Year 4 Spring #1) and the Big Data technical elective (Year 4 Spring #4) replaced by the "General track
-- elective" pool: 3 general boxes, 9 credits, one per Big Data track box (team decision (Omar, 2026-12-01); the
-- bylaw's 12 credit hours is the open data gap old_general_track_elective_credits). Their "XXXX XXX" box is
-- copied from the Big Data sheet like any box. The 4th general box seeded before 2026-12-01 in Year 4 Spring after
-- the sheet's last printed "#" (position 8 on the Intensive templates, 7 on the ENGL1 templates) gets no slot
-- and the second DELETE removes it from databases seeded before. It matches the exact row (template, year,
-- term, position and the "General track elective" pool): a 4th box an admin changed or moved is not matched,
-- stays, and the count check at the end stops the seed, so this file rolls back.
DELETE FROM plan_slot ps
USING plan_template pt, bylaw b, course c
WHERE pt.id = ps.plan_template_id
  AND b.id = pt.bylaw_id
  AND b.code = 'old_cs'
  AND pt.source_sheet IN ('Science_ENGL1_Media', 'Math_ENGL1_Media')
  AND ps.study_year = 4
  AND ps.term_type = 'fall'
  AND ps.position = 6
  AND c.id = ps.course_id
  AND c.bylaw_id = b.id
  AND c.code = 'NSCI 102';

DELETE FROM plan_slot ps
USING plan_template pt, bylaw b, elective_pool ep, (VALUES
    ('Science_Intensive_General', 4, 'spring', 8),
    ('Math_Intensive_General', 4, 'spring', 8),
    ('Science_ENGL1_General', 4, 'spring', 7),
    ('Math_ENGL1_General', 4, 'spring', 7)
  ) AS d (source_sheet, study_year, term_type, position)
WHERE pt.id = ps.plan_template_id
  AND b.id = pt.bylaw_id
  AND b.code = 'old_cs'
  AND pt.source_sheet = d.source_sheet
  AND ps.study_year = d.study_year
  AND ps.term_type = d.term_type
  AND ps.position = d.position
  AND ep.id = ps.elective_pool_id
  AND ep.bylaw_id = b.id
  AND ep.name = 'General track elective';

INSERT INTO plan_slot (
  plan_template_id,
  study_year,
  term_type,
  position,
  course_id,
  elective_pool_id,
  source_reference
)
SELECT
  pt.id,
  v.study_year,
  v.term_type,
  v.position,
  c.id,
  ep.id,
  v.source_reference
FROM (VALUES
  ('Science_Intensive_Media', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B5'),
  ('Science_Intensive_Media', 1, 'fall', 2, 'ENGL 001', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B6'),
  ('Science_Intensive_Media', 1, 'fall', 3, 'MATH 100', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B7'),
  ('Science_Intensive_Media', 1, 'fall', 4, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B8'),
  ('Science_Intensive_Media', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B16'),
  ('Science_Intensive_Media', 2, 'fall', 2, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B17'),
  ('Science_Intensive_Media', 2, 'fall', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B18'),
  ('Science_Intensive_Media', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B19'),
  ('Science_Intensive_Media', 2, 'fall', 5, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B20'),
  ('Science_Intensive_Media', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B21'),
  ('Science_Intensive_Media', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B27'),
  ('Science_Intensive_Media', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B28'),
  ('Science_Intensive_Media', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B29'),
  ('Science_Intensive_Media', 3, 'fall', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B30'),
  ('Science_Intensive_Media', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B31'),
  ('Science_Intensive_Media', 3, 'fall', 6, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B32'),
  ('Science_Intensive_Media', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B38'),
  ('Science_Intensive_Media', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B39'),
  ('Science_Intensive_Media', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B40'),
  ('Science_Intensive_Media', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B41'),
  ('Science_Intensive_Media', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B42'),
  ('Science_Intensive_Media', 4, 'fall', 6, 'CSCI 452', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, B43'),
  ('Science_Intensive_Media', 1, 'spring', 1, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H5'),
  ('Science_Intensive_Media', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H6'),
  ('Science_Intensive_Media', 1, 'spring', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H7'),
  ('Science_Intensive_Media', 1, 'spring', 4, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H8'),
  ('Science_Intensive_Media', 1, 'spring', 5, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H9'),
  ('Science_Intensive_Media', 1, 'spring', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H10'),
  ('Science_Intensive_Media', 2, 'spring', 1, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H16'),
  ('Science_Intensive_Media', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H17'),
  ('Science_Intensive_Media', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H18'),
  ('Science_Intensive_Media', 2, 'spring', 4, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H19'),
  ('Science_Intensive_Media', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H20'),
  ('Science_Intensive_Media', 2, 'spring', 6, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H21'),
  ('Science_Intensive_Media', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H27'),
  ('Science_Intensive_Media', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H28'),
  ('Science_Intensive_Media', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H29'),
  ('Science_Intensive_Media', 3, 'spring', 4, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H30'),
  ('Science_Intensive_Media', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H31'),
  ('Science_Intensive_Media', 3, 'spring', 6, 'CSCI 451', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H32'),
  ('Science_Intensive_Media', 4, 'spring', 1, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H38'),
  ('Science_Intensive_Media', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H39'),
  ('Science_Intensive_Media', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H40'),
  ('Science_Intensive_Media', 4, 'spring', 4, NULL, 'Media track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H41'),
  ('Science_Intensive_Media', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H42'),
  ('Science_Intensive_Media', 4, 'spring', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Science_Intensive_Media', 4, 'spring', 7, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media, H44'),
  ('Science_Intensive_bigdata', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B5'),
  ('Science_Intensive_bigdata', 1, 'fall', 2, 'ENGL 001', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B6'),
  ('Science_Intensive_bigdata', 1, 'fall', 3, 'MATH 100', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B7'),
  ('Science_Intensive_bigdata', 1, 'fall', 4, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B8'),
  ('Science_Intensive_bigdata', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B16'),
  ('Science_Intensive_bigdata', 2, 'fall', 2, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B17'),
  ('Science_Intensive_bigdata', 2, 'fall', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B18'),
  ('Science_Intensive_bigdata', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B19'),
  ('Science_Intensive_bigdata', 2, 'fall', 5, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B20'),
  ('Science_Intensive_bigdata', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B21'),
  ('Science_Intensive_bigdata', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B27'),
  ('Science_Intensive_bigdata', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B28'),
  ('Science_Intensive_bigdata', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B29'),
  ('Science_Intensive_bigdata', 3, 'fall', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B30'),
  ('Science_Intensive_bigdata', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B31'),
  ('Science_Intensive_bigdata', 3, 'fall', 6, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B32'),
  ('Science_Intensive_bigdata', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B38'),
  ('Science_Intensive_bigdata', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B39'),
  ('Science_Intensive_bigdata', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B40'),
  ('Science_Intensive_bigdata', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B41'),
  ('Science_Intensive_bigdata', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B42'),
  ('Science_Intensive_bigdata', 4, 'fall', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B43'),
  ('Science_Intensive_bigdata', 1, 'spring', 1, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H5'),
  ('Science_Intensive_bigdata', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H6'),
  ('Science_Intensive_bigdata', 1, 'spring', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H7'),
  ('Science_Intensive_bigdata', 1, 'spring', 4, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H8'),
  ('Science_Intensive_bigdata', 1, 'spring', 5, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H9'),
  ('Science_Intensive_bigdata', 1, 'spring', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H10'),
  ('Science_Intensive_bigdata', 2, 'spring', 1, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H16'),
  ('Science_Intensive_bigdata', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H17'),
  ('Science_Intensive_bigdata', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H18'),
  ('Science_Intensive_bigdata', 2, 'spring', 4, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H19'),
  ('Science_Intensive_bigdata', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H20'),
  ('Science_Intensive_bigdata', 2, 'spring', 6, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H21'),
  ('Science_Intensive_bigdata', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H27'),
  ('Science_Intensive_bigdata', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H28'),
  ('Science_Intensive_bigdata', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H29'),
  ('Science_Intensive_bigdata', 3, 'spring', 4, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H30'),
  ('Science_Intensive_bigdata', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H31'),
  ('Science_Intensive_bigdata', 3, 'spring', 6, 'CSCI 461', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H32'),
  ('Science_Intensive_bigdata', 4, 'spring', 1, 'CSCI 467', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H38'),
  ('Science_Intensive_bigdata', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H39'),
  ('Science_Intensive_bigdata', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H40'),
  ('Science_Intensive_bigdata', 4, 'spring', 4, NULL, 'Big Data track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H41'),
  ('Science_Intensive_bigdata', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H42'),
  ('Science_Intensive_bigdata', 4, 'spring', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Science_Intensive_bigdata', 4, 'spring', 7, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H44'),
  ('Science_ENGL1_Media', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B5'),
  ('Science_ENGL1_Media', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B6'),
  ('Science_ENGL1_Media', 1, 'fall', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B7'),
  ('Science_ENGL1_Media', 1, 'fall', 4, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B8'),
  ('Science_ENGL1_Media', 1, 'fall', 5, 'MATH 100', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B9'),
  ('Science_ENGL1_Media', 1, 'fall', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B10'),
  ('Science_ENGL1_Media', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B16'),
  ('Science_ENGL1_Media', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B17'),
  ('Science_ENGL1_Media', 2, 'fall', 3, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B18'),
  ('Science_ENGL1_Media', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B19'),
  ('Science_ENGL1_Media', 2, 'fall', 5, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B20'),
  ('Science_ENGL1_Media', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B21'),
  ('Science_ENGL1_Media', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B27'),
  ('Science_ENGL1_Media', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B28'),
  ('Science_ENGL1_Media', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B29'),
  ('Science_ENGL1_Media', 3, 'fall', 4, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B30'),
  ('Science_ENGL1_Media', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B31'),
  ('Science_ENGL1_Media', 3, 'fall', 6, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B32'),
  ('Science_ENGL1_Media', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B38'),
  ('Science_ENGL1_Media', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B39'),
  ('Science_ENGL1_Media', 4, 'fall', 3, 'CSCI 452', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B40'),
  ('Science_ENGL1_Media', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B41'),
  ('Science_ENGL1_Media', 4, 'fall', 5, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, B42'),
  ('Science_ENGL1_Media', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H5'),
  ('Science_ENGL1_Media', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H6'),
  ('Science_ENGL1_Media', 1, 'spring', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H7'),
  ('Science_ENGL1_Media', 1, 'spring', 4, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H8'),
  ('Science_ENGL1_Media', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H9'),
  ('Science_ENGL1_Media', 1, 'spring', 6, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H10'),
  ('Science_ENGL1_Media', 2, 'spring', 1, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H16'),
  ('Science_ENGL1_Media', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H17'),
  ('Science_ENGL1_Media', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H18'),
  ('Science_ENGL1_Media', 2, 'spring', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H19'),
  ('Science_ENGL1_Media', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H20'),
  ('Science_ENGL1_Media', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H27'),
  ('Science_ENGL1_Media', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H28'),
  ('Science_ENGL1_Media', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H29'),
  ('Science_ENGL1_Media', 3, 'spring', 4, 'CSCI 451', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H30'),
  ('Science_ENGL1_Media', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H31'),
  ('Science_ENGL1_Media', 3, 'spring', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H32'),
  ('Science_ENGL1_Media', 4, 'spring', 1, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H38 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Science_ENGL1_Media', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H39'),
  ('Science_ENGL1_Media', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H40'),
  ('Science_ENGL1_Media', 4, 'spring', 4, NULL, 'Media track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H41'),
  ('Science_ENGL1_Media', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H42'),
  ('Science_ENGL1_Media', 4, 'spring', 6, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Media, H43'),
  ('Science_ENGL1_Bigdata', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B5'),
  ('Science_ENGL1_Bigdata', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B6'),
  ('Science_ENGL1_Bigdata', 1, 'fall', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B7'),
  ('Science_ENGL1_Bigdata', 1, 'fall', 4, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B8'),
  ('Science_ENGL1_Bigdata', 1, 'fall', 5, 'MATH 100', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B9'),
  ('Science_ENGL1_Bigdata', 1, 'fall', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B10'),
  ('Science_ENGL1_Bigdata', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B16'),
  ('Science_ENGL1_Bigdata', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B17'),
  ('Science_ENGL1_Bigdata', 2, 'fall', 3, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B18'),
  ('Science_ENGL1_Bigdata', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B19'),
  ('Science_ENGL1_Bigdata', 2, 'fall', 5, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B20'),
  ('Science_ENGL1_Bigdata', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B21'),
  ('Science_ENGL1_Bigdata', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B27'),
  ('Science_ENGL1_Bigdata', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B28'),
  ('Science_ENGL1_Bigdata', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B29'),
  ('Science_ENGL1_Bigdata', 3, 'fall', 4, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B30'),
  ('Science_ENGL1_Bigdata', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B31'),
  ('Science_ENGL1_Bigdata', 3, 'fall', 6, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B32'),
  ('Science_ENGL1_Bigdata', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B38'),
  ('Science_ENGL1_Bigdata', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B39'),
  ('Science_ENGL1_Bigdata', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B40'),
  ('Science_ENGL1_Bigdata', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B41'),
  ('Science_ENGL1_Bigdata', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B42'),
  ('Science_ENGL1_Bigdata', 4, 'fall', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Science_ENGL1_Bigdata', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H5'),
  ('Science_ENGL1_Bigdata', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H6'),
  ('Science_ENGL1_Bigdata', 1, 'spring', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H7'),
  ('Science_ENGL1_Bigdata', 1, 'spring', 4, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H8'),
  ('Science_ENGL1_Bigdata', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H9'),
  ('Science_ENGL1_Bigdata', 1, 'spring', 6, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H10'),
  ('Science_ENGL1_Bigdata', 2, 'spring', 1, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H16'),
  ('Science_ENGL1_Bigdata', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H17'),
  ('Science_ENGL1_Bigdata', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H18'),
  ('Science_ENGL1_Bigdata', 2, 'spring', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H19'),
  ('Science_ENGL1_Bigdata', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H20'),
  ('Science_ENGL1_Bigdata', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H27'),
  ('Science_ENGL1_Bigdata', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H28'),
  ('Science_ENGL1_Bigdata', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H29'),
  ('Science_ENGL1_Bigdata', 3, 'spring', 4, 'CSCI 461', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H30'),
  ('Science_ENGL1_Bigdata', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H31'),
  ('Science_ENGL1_Bigdata', 3, 'spring', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H32'),
  ('Science_ENGL1_Bigdata', 4, 'spring', 1, 'CSCI 467', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H38'),
  ('Science_ENGL1_Bigdata', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H39'),
  ('Science_ENGL1_Bigdata', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H40'),
  ('Science_ENGL1_Bigdata', 4, 'spring', 4, NULL, 'Big Data track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H41'),
  ('Science_ENGL1_Bigdata', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H42'),
  ('Math_ENGL1_Media', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B5'),
  ('Math_ENGL1_Media', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B6'),
  ('Math_ENGL1_Media', 1, 'fall', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B7'),
  ('Math_ENGL1_Media', 1, 'fall', 4, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B8'),
  ('Math_ENGL1_Media', 1, 'fall', 5, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B9'),
  ('Math_ENGL1_Media', 1, 'fall', 6, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B10'),
  ('Math_ENGL1_Media', 2, 'fall', 1, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B16'),
  ('Math_ENGL1_Media', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B17'),
  ('Math_ENGL1_Media', 2, 'fall', 3, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B18'),
  ('Math_ENGL1_Media', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B19'),
  ('Math_ENGL1_Media', 2, 'fall', 5, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B20'),
  ('Math_ENGL1_Media', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B21'),
  ('Math_ENGL1_Media', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B27'),
  ('Math_ENGL1_Media', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B28'),
  ('Math_ENGL1_Media', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B29'),
  ('Math_ENGL1_Media', 3, 'fall', 4, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B30'),
  ('Math_ENGL1_Media', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B31'),
  ('Math_ENGL1_Media', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B38'),
  ('Math_ENGL1_Media', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B39'),
  ('Math_ENGL1_Media', 4, 'fall', 3, 'CSCI 452', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B40'),
  ('Math_ENGL1_Media', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B41'),
  ('Math_ENGL1_Media', 4, 'fall', 5, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, B42'),
  ('Math_ENGL1_Media', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H5'),
  ('Math_ENGL1_Media', 1, 'spring', 2, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H6'),
  ('Math_ENGL1_Media', 1, 'spring', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H7'),
  ('Math_ENGL1_Media', 1, 'spring', 4, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H8'),
  ('Math_ENGL1_Media', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H9'),
  ('Math_ENGL1_Media', 1, 'spring', 6, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H10'),
  ('Math_ENGL1_Media', 2, 'spring', 1, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H16'),
  ('Math_ENGL1_Media', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H17'),
  ('Math_ENGL1_Media', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H18'),
  ('Math_ENGL1_Media', 2, 'spring', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H19'),
  ('Math_ENGL1_Media', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H20'),
  ('Math_ENGL1_Media', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H27'),
  ('Math_ENGL1_Media', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H28'),
  ('Math_ENGL1_Media', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H29'),
  ('Math_ENGL1_Media', 3, 'spring', 4, 'CSCI 451', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H30'),
  ('Math_ENGL1_Media', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H31'),
  ('Math_ENGL1_Media', 3, 'spring', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H32'),
  ('Math_ENGL1_Media', 4, 'spring', 1, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H38 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Math_ENGL1_Media', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H39'),
  ('Math_ENGL1_Media', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H40'),
  ('Math_ENGL1_Media', 4, 'spring', 4, NULL, 'Media track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H41'),
  ('Math_ENGL1_Media', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H42'),
  ('Math_ENGL1_Media', 4, 'spring', 6, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Media, H43'),
  ('Math_ENGL1_Bigdata', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B5'),
  ('Math_ENGL1_Bigdata', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B6'),
  ('Math_ENGL1_Bigdata', 1, 'fall', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B7'),
  ('Math_ENGL1_Bigdata', 1, 'fall', 4, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B8'),
  ('Math_ENGL1_Bigdata', 1, 'fall', 5, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B9'),
  ('Math_ENGL1_Bigdata', 1, 'fall', 6, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B10'),
  ('Math_ENGL1_Bigdata', 2, 'fall', 1, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B16'),
  ('Math_ENGL1_Bigdata', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B17'),
  ('Math_ENGL1_Bigdata', 2, 'fall', 3, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B18'),
  ('Math_ENGL1_Bigdata', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B19'),
  ('Math_ENGL1_Bigdata', 2, 'fall', 5, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B20'),
  ('Math_ENGL1_Bigdata', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B21'),
  ('Math_ENGL1_Bigdata', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B27'),
  ('Math_ENGL1_Bigdata', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B28'),
  ('Math_ENGL1_Bigdata', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B29'),
  ('Math_ENGL1_Bigdata', 3, 'fall', 4, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B30'),
  ('Math_ENGL1_Bigdata', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B31'),
  ('Math_ENGL1_Bigdata', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B38'),
  ('Math_ENGL1_Bigdata', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B39'),
  ('Math_ENGL1_Bigdata', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B40'),
  ('Math_ENGL1_Bigdata', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B41'),
  ('Math_ENGL1_Bigdata', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B42'),
  ('Math_ENGL1_Bigdata', 4, 'fall', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Math_ENGL1_Bigdata', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H5'),
  ('Math_ENGL1_Bigdata', 1, 'spring', 2, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H6'),
  ('Math_ENGL1_Bigdata', 1, 'spring', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H7'),
  ('Math_ENGL1_Bigdata', 1, 'spring', 4, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H8'),
  ('Math_ENGL1_Bigdata', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H9'),
  ('Math_ENGL1_Bigdata', 1, 'spring', 6, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H10'),
  ('Math_ENGL1_Bigdata', 2, 'spring', 1, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H16'),
  ('Math_ENGL1_Bigdata', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H17'),
  ('Math_ENGL1_Bigdata', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H18'),
  ('Math_ENGL1_Bigdata', 2, 'spring', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H19'),
  ('Math_ENGL1_Bigdata', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H20'),
  ('Math_ENGL1_Bigdata', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H27'),
  ('Math_ENGL1_Bigdata', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H28'),
  ('Math_ENGL1_Bigdata', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H29'),
  ('Math_ENGL1_Bigdata', 3, 'spring', 4, 'CSCI 461', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H30'),
  ('Math_ENGL1_Bigdata', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H31'),
  ('Math_ENGL1_Bigdata', 3, 'spring', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H32'),
  ('Math_ENGL1_Bigdata', 4, 'spring', 1, 'CSCI 467', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H38'),
  ('Math_ENGL1_Bigdata', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H39'),
  ('Math_ENGL1_Bigdata', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H40'),
  ('Math_ENGL1_Bigdata', 4, 'spring', 4, NULL, 'Big Data track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H41'),
  ('Math_ENGL1_Bigdata', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H42'),
  ('Math_Intensive_Media', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B5'),
  ('Math_Intensive_Media', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B6'),
  ('Math_Intensive_Media', 1, 'fall', 3, 'ENGL 001', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B7'),
  ('Math_Intensive_Media', 1, 'fall', 4, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B8'),
  ('Math_Intensive_Media', 2, 'fall', 1, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B16'),
  ('Math_Intensive_Media', 2, 'fall', 2, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B17'),
  ('Math_Intensive_Media', 2, 'fall', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B18'),
  ('Math_Intensive_Media', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B19'),
  ('Math_Intensive_Media', 2, 'fall', 5, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B20'),
  ('Math_Intensive_Media', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B21'),
  ('Math_Intensive_Media', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B27'),
  ('Math_Intensive_Media', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B28'),
  ('Math_Intensive_Media', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B29'),
  ('Math_Intensive_Media', 3, 'fall', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B30'),
  ('Math_Intensive_Media', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B31'),
  ('Math_Intensive_Media', 3, 'fall', 6, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B32'),
  ('Math_Intensive_Media', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B38'),
  ('Math_Intensive_Media', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B39'),
  ('Math_Intensive_Media', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B40'),
  ('Math_Intensive_Media', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B41'),
  ('Math_Intensive_Media', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B42'),
  ('Math_Intensive_Media', 4, 'fall', 6, 'CSCI 452', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, B43'),
  ('Math_Intensive_Media', 1, 'spring', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H5'),
  ('Math_Intensive_Media', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H6'),
  ('Math_Intensive_Media', 1, 'spring', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H7'),
  ('Math_Intensive_Media', 1, 'spring', 4, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H8'),
  ('Math_Intensive_Media', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H9'),
  ('Math_Intensive_Media', 1, 'spring', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H10'),
  ('Math_Intensive_Media', 2, 'spring', 1, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H16'),
  ('Math_Intensive_Media', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H17'),
  ('Math_Intensive_Media', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H18'),
  ('Math_Intensive_Media', 2, 'spring', 4, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H19'),
  ('Math_Intensive_Media', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H20'),
  ('Math_Intensive_Media', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H27'),
  ('Math_Intensive_Media', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H28'),
  ('Math_Intensive_Media', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H29'),
  ('Math_Intensive_Media', 3, 'spring', 4, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H30'),
  ('Math_Intensive_Media', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H31'),
  ('Math_Intensive_Media', 3, 'spring', 6, 'CSCI 451', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H32'),
  ('Math_Intensive_Media', 4, 'spring', 1, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H38'),
  ('Math_Intensive_Media', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H39'),
  ('Math_Intensive_Media', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H40'),
  ('Math_Intensive_Media', 4, 'spring', 4, NULL, 'Media track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H41'),
  ('Math_Intensive_Media', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H42'),
  ('Math_Intensive_Media', 4, 'spring', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Math_Intensive_Media', 4, 'spring', 7, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Media, H44'),
  ('Math_Intensive_Bigdata', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B5'),
  ('Math_Intensive_Bigdata', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B6'),
  ('Math_Intensive_Bigdata', 1, 'fall', 3, 'ENGL 001', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B7'),
  ('Math_Intensive_Bigdata', 1, 'fall', 4, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B8'),
  ('Math_Intensive_Bigdata', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B16'),
  ('Math_Intensive_Bigdata', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B17'),
  ('Math_Intensive_Bigdata', 2, 'fall', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B18'),
  ('Math_Intensive_Bigdata', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B19'),
  ('Math_Intensive_Bigdata', 2, 'fall', 5, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B20'),
  ('Math_Intensive_Bigdata', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B21'),
  ('Math_Intensive_Bigdata', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B27'),
  ('Math_Intensive_Bigdata', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B28'),
  ('Math_Intensive_Bigdata', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B29'),
  ('Math_Intensive_Bigdata', 3, 'fall', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B30'),
  ('Math_Intensive_Bigdata', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B31'),
  ('Math_Intensive_Bigdata', 3, 'fall', 6, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B32'),
  ('Math_Intensive_Bigdata', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B38'),
  ('Math_Intensive_Bigdata', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B39'),
  ('Math_Intensive_Bigdata', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B40'),
  ('Math_Intensive_Bigdata', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B41'),
  ('Math_Intensive_Bigdata', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B42'),
  ('Math_Intensive_Bigdata', 4, 'fall', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B43'),
  ('Math_Intensive_Bigdata', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H5'),
  ('Math_Intensive_Bigdata', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H6'),
  ('Math_Intensive_Bigdata', 1, 'spring', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H7'),
  ('Math_Intensive_Bigdata', 1, 'spring', 4, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H8'),
  ('Math_Intensive_Bigdata', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H9'),
  ('Math_Intensive_Bigdata', 1, 'spring', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H10'),
  ('Math_Intensive_Bigdata', 2, 'spring', 1, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H16'),
  ('Math_Intensive_Bigdata', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H17'),
  ('Math_Intensive_Bigdata', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H18'),
  ('Math_Intensive_Bigdata', 2, 'spring', 4, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H19'),
  ('Math_Intensive_Bigdata', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H20'),
  ('Math_Intensive_Bigdata', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H27'),
  ('Math_Intensive_Bigdata', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H28'),
  ('Math_Intensive_Bigdata', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H29'),
  ('Math_Intensive_Bigdata', 3, 'spring', 4, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H30'),
  ('Math_Intensive_Bigdata', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H31'),
  ('Math_Intensive_Bigdata', 3, 'spring', 6, 'CSCI 461', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H32'),
  ('Math_Intensive_Bigdata', 4, 'spring', 1, 'CSCI 467', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H38'),
  ('Math_Intensive_Bigdata', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H39'),
  ('Math_Intensive_Bigdata', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H40'),
  ('Math_Intensive_Bigdata', 4, 'spring', 4, NULL, 'Big Data track technical elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H41'),
  ('Math_Intensive_Bigdata', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H42'),
  ('Math_Intensive_Bigdata', 4, 'spring', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI"); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Math_Intensive_Bigdata', 4, 'spring', 7, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H44'),
  ('Science_Intensive_General', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'fall', 2, 'ENGL 001', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'fall', 3, 'MATH 100', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'fall', 4, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'fall', 2, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'fall', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'fall', 5, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B21 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'fall', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B30 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'fall', 6, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B32 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B38 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B41 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'fall', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, B43 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'spring', 1, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'spring', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'spring', 4, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'spring', 5, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H9 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 1, 'spring', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H10 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'spring', 1, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'spring', 4, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 2, 'spring', 6, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H21 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'spring', 4, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H30 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 3, 'spring', 6, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H32 (CSCI 461); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Science_Intensive_General', 4, 'spring', 1, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H38 (CSCI 467); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Science_Intensive_General', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'spring', 4, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H41 (Big Data track technical elective); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Science_Intensive_General', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_Intensive_General', 4, 'spring', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI") (copied to the general plan: team decision (Omar, 2026-11-28)); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Science_Intensive_General', 4, 'spring', 7, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_bigdata, H44 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'fall', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'fall', 4, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'fall', 5, 'MATH 100', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B9 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'fall', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B10 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'fall', 3, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'fall', 5, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B21 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'fall', 4, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B30 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'fall', 6, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B32 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B38 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B41 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'fall', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, B43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI") (copied to the general plan: team decision (Omar, 2026-11-28)); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Science_ENGL1_General', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'spring', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'spring', 4, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H9 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 1, 'spring', 6, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H10 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'spring', 1, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'spring', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'spring', 4, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H30 (CSCI 461); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Science_ENGL1_General', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 3, 'spring', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H32 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'spring', 1, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H38 (CSCI 467); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Science_ENGL1_General', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Science_ENGL1_General', 4, 'spring', 4, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H41 (Big Data track technical elective); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Science_ENGL1_General', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Science_ENGL1_Bigdata, H42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'fall', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'fall', 4, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'fall', 5, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B9 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'fall', 6, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B10 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'fall', 1, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'fall', 3, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'fall', 5, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B21 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'fall', 4, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B30 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B38 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B41 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'fall', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, B43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI") (copied to the general plan: team decision (Omar, 2026-11-28)); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Math_ENGL1_General', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'spring', 2, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'spring', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'spring', 4, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H9 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 1, 'spring', 6, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H10 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'spring', 1, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'spring', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'spring', 4, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H30 (CSCI 461); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Math_ENGL1_General', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 3, 'spring', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H32 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'spring', 1, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H38 (CSCI 467); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Math_ENGL1_General', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_ENGL1_General', 4, 'spring', 4, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H41 (Big Data track technical elective); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Math_ENGL1_General', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_ENGL1_Bigdata, H42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'fall', 1, 'CSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'fall', 2, 'CSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'fall', 3, 'ENGL 001', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'fall', 4, 'MATH 111', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'fall', 1, 'ECEN 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'fall', 2, 'CSCI 207', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'fall', 3, 'ENGL 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'fall', 4, 'MATH 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'fall', 5, 'CSCI 205', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'fall', 6, 'MATH 211', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B21 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'fall', 1, 'CSCI 311', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'fall', 2, 'CSCI 313', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'fall', 3, 'CSCI 322', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'fall', 4, 'ENGL 202', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B30 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'fall', 5, 'MATH 301', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'fall', 6, 'HUMA 103', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B32 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'fall', 1, 'COMM 401', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B38 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'fall', 2, 'CSCI 417', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'fall', 3, 'CSCI 495', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'fall', 4, 'CSCI 415', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B41 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'fall', 5, 'SSCI 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'fall', 6, 'SSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, B43 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'spring', 1, 'CSCI 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H5 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'spring', 2, 'PHYS 101C', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H6 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'spring', 3, 'ENGL 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H7 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'spring', 4, 'MATH 112', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H8 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'spring', 5, 'HUMA 101', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H9 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 1, 'spring', 6, 'HUMA 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H10 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'spring', 1, 'MATH 210', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H16 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'spring', 2, 'CSCI 221', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H17 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'spring', 3, 'CSCI 208', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H18 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'spring', 4, 'ENGL 201', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H19 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 2, 'spring', 5, 'MATH 203', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H20 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'spring', 1, 'CSCI 315', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H27 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'spring', 2, 'CSCI 305', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H28 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'spring', 3, 'CSCI 419', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H29 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'spring', 4, 'CSCI 217', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H30 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'spring', 5, 'CSCI 463', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H31 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 3, 'spring', 6, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H32 (CSCI 461); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Math_Intensive_General', 4, 'spring', 1, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H38 (CSCI 467); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Math_Intensive_General', 4, 'spring', 2, 'CSCI 490', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H39 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'spring', 3, 'CSCI 496', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H40 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'spring', 4, NULL, 'General track elective', 'CS Old Bylaws.pdf, course tables, pp.21-22; elective list, p.30; general elective box in place of CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H41 (Big Data track technical elective); 1 general box in Year 3 Spring and 2 in Year 4 Spring, in the places of the Big Data track boxes, not 2 in Semester 7 and 2 in Semester 8 as on the sample study plan p.28, to keep Year 4 Fall within the credit cap: team decision (Omar, 2026-11-28); 3 general boxes (9 credits), one per Big Data track box: team decision (Omar, 2026-12-01)'),
  ('Math_Intensive_General', 4, 'spring', 5, 'SSCI 105', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H42 (copied to the general plan: team decision (Omar, 2026-11-28))'),
  ('Math_Intensive_General', 4, 'spring', 6, NULL, 'General education elective', 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H43 ("XXXX XXX", "Elective HUMA, SSCI or NSCI") (copied to the general plan: team decision (Omar, 2026-11-28)); pool General education elective: team decision (Omar, 2026-11-28)'),
  ('Math_Intensive_General', 4, 'spring', 7, 'NSCI 102', NULL, 'CS-StudyPlan_Sep 24.xlsx, sheet Math_Intensive_Bigdata, H44 (copied to the general plan: team decision (Omar, 2026-11-28))')
) AS v (source_sheet, study_year, term_type, position, course_code, pool_name, source_reference)
JOIN plan_template pt ON pt.source_sheet = v.source_sheet
LEFT JOIN course c ON c.bylaw_id = pt.bylaw_id AND c.code = v.course_code
LEFT JOIN elective_pool ep ON ep.bylaw_id = pt.bylaw_id AND (ep.track_id = pt.track_id OR ep.track_id IS NULL) AND ep.name = v.pool_name
WHERE (v.course_code IS NULL) = (c.id IS NULL)
  AND (v.pool_name IS NULL) = (ep.id IS NULL)
ON CONFLICT (plan_template_id, study_year, term_type, position) DO UPDATE SET
  course_id = EXCLUDED.course_id,
  elective_pool_id = EXCLUDED.elective_pool_id,
  source_reference = EXCLUDED.source_reference,
  updated_at = now();

-- check: 552 slots (520 course, 32 pool) in the 12 old templates (8 sheets: 368 = 352 course + 16 pool; 4 general:
-- 184 = 168 course + 16 pool), the count of each template, CSCI 207 -> CSCI 112, Science_Intensive_bigdata year 2
-- fall = 19 credits including ECEN 101C, every term's stored credits (course credits + 3 per pool box) = its
-- expected total, which is the printed term total (general templates: the Big Data total with the general boxes)
-- except Year 4 Fall of Science_ENGL1_Media and Math_ENGL1_Media (printed 17 with NSCI 102 twice, stored 14),
-- one "General education elective" box per old template at its "XXXX XXX" place, the 2 deleted B43 NSCI 102 rows
-- gone and one NSCI 102 slot (Year 3 Fall #4) on those 2 sheets, and each general template = its Big Data template
-- minus CSCI 461, CSCI 467 and the technical elective, plus 3 "General track elective" boxes (team decision
-- (Omar, 2026-12-01); so the 4th box of 2026-11-28 is gone)
DO $$
DECLARE
  total_count integer;
  course_count integer;
  pool_count integer;
  bad_template_count integer;
  requisite_count integer;
  y2_credits integer;
  y2_ecen integer;
  bad_term_count integer;
  bad_copy_count integer;
  bad_gen_ed_count integer;
  bad_nsci_count integer;
BEGIN
  SELECT count(*), count(ps.course_id), count(ps.elective_pool_id)
  INTO total_count, course_count, pool_count
  FROM plan_slot ps
  JOIN plan_template pt ON pt.id = ps.plan_template_id
  JOIN bylaw b ON b.id = pt.bylaw_id
  WHERE b.code = 'old_cs';

  SELECT count(*) INTO bad_template_count
  FROM (VALUES
    ('Science_Intensive_Media', 47),
    ('Science_Intensive_bigdata', 47),
    ('Science_ENGL1_Media', 46),
    ('Science_ENGL1_Bigdata', 46),
    ('Math_ENGL1_Media', 45),
    ('Math_ENGL1_Bigdata', 45),
    ('Math_Intensive_Media', 46),
    ('Math_Intensive_Bigdata', 46),
    ('Science_Intensive_General', 47),
    ('Science_ENGL1_General', 46),
    ('Math_ENGL1_General', 45),
    ('Math_Intensive_General', 46)
  ) AS e (source_sheet, slot_count)
  WHERE e.slot_count <> (
    SELECT count(*) FROM plan_slot ps
    JOIN plan_template pt ON pt.id = ps.plan_template_id
    WHERE pt.source_sheet = e.source_sheet
  );

  SELECT count(*) INTO requisite_count
  FROM requisite r
  JOIN course c ON c.id = r.course_id
  JOIN course rc ON rc.id = r.required_course_id
  JOIN bylaw b ON b.id = c.bylaw_id
  WHERE b.code = 'old_cs' AND c.code = 'CSCI 207' AND rc.code = 'CSCI 112' AND r.requisite_type = 'course';

  SELECT coalesce(sum(c.credits), 0), count(*) FILTER (WHERE c.code = 'ECEN 101C')
  INTO y2_credits, y2_ecen
  FROM plan_slot ps
  JOIN plan_template pt ON pt.id = ps.plan_template_id
  JOIN course c ON c.id = ps.course_id
  WHERE pt.source_sheet = 'Science_Intensive_bigdata' AND ps.study_year = 2 AND ps.term_type = 'fall';

  SELECT count(*) INTO bad_term_count
  FROM (VALUES
    ('Science_Intensive_Media', 1, 'fall', 6, 6),
    ('Science_Intensive_Media', 1, 'spring', 18, 18),
    ('Science_Intensive_Media', 2, 'fall', 19, 19),
    ('Science_Intensive_Media', 2, 'spring', 19, 19),
    ('Science_Intensive_Media', 3, 'fall', 19, 19),
    ('Science_Intensive_Media', 3, 'spring', 18, 18),
    ('Science_Intensive_Media', 4, 'fall', 17, 17),
    ('Science_Intensive_Media', 4, 'spring', 19, 19),
    ('Science_Intensive_bigdata', 1, 'fall', 6, 6),
    ('Science_Intensive_bigdata', 1, 'spring', 18, 18),
    ('Science_Intensive_bigdata', 2, 'fall', 19, 19),
    ('Science_Intensive_bigdata', 2, 'spring', 19, 19),
    ('Science_Intensive_bigdata', 3, 'fall', 19, 19),
    ('Science_Intensive_bigdata', 3, 'spring', 18, 18),
    ('Science_Intensive_bigdata', 4, 'fall', 17, 17),
    ('Science_Intensive_bigdata', 4, 'spring', 19, 19),
    ('Science_ENGL1_Media', 1, 'fall', 13, 13),
    ('Science_ENGL1_Media', 1, 'spring', 19, 19),
    ('Science_ENGL1_Media', 2, 'fall', 19, 19),
    ('Science_ENGL1_Media', 2, 'spring', 17, 17),
    ('Science_ENGL1_Media', 3, 'fall', 19, 19),
    ('Science_ENGL1_Media', 3, 'spring', 18, 18),
    ('Science_ENGL1_Media', 4, 'fall', 17, 14),
    ('Science_ENGL1_Media', 4, 'spring', 16, 16),
    ('Science_ENGL1_Bigdata', 1, 'fall', 13, 13),
    ('Science_ENGL1_Bigdata', 1, 'spring', 19, 19),
    ('Science_ENGL1_Bigdata', 2, 'fall', 19, 19),
    ('Science_ENGL1_Bigdata', 2, 'spring', 17, 17),
    ('Science_ENGL1_Bigdata', 3, 'fall', 19, 19),
    ('Science_ENGL1_Bigdata', 3, 'spring', 18, 18),
    ('Science_ENGL1_Bigdata', 4, 'fall', 17, 17),
    ('Science_ENGL1_Bigdata', 4, 'spring', 13, 13),
    ('Math_ENGL1_Media', 1, 'fall', 18, 18),
    ('Math_ENGL1_Media', 1, 'spring', 18, 18),
    ('Math_ENGL1_Media', 2, 'fall', 18, 18),
    ('Math_ENGL1_Media', 2, 'spring', 17, 17),
    ('Math_ENGL1_Media', 3, 'fall', 16, 16),
    ('Math_ENGL1_Media', 3, 'spring', 18, 18),
    ('Math_ENGL1_Media', 4, 'fall', 17, 14),
    ('Math_ENGL1_Media', 4, 'spring', 16, 16),
    ('Math_ENGL1_Bigdata', 1, 'fall', 18, 18),
    ('Math_ENGL1_Bigdata', 1, 'spring', 18, 18),
    ('Math_ENGL1_Bigdata', 2, 'fall', 18, 18),
    ('Math_ENGL1_Bigdata', 2, 'spring', 17, 17),
    ('Math_ENGL1_Bigdata', 3, 'fall', 16, 16),
    ('Math_ENGL1_Bigdata', 3, 'spring', 18, 18),
    ('Math_ENGL1_Bigdata', 4, 'fall', 17, 17),
    ('Math_ENGL1_Bigdata', 4, 'spring', 13, 13),
    ('Math_Intensive_Media', 1, 'fall', 10, 10),
    ('Math_Intensive_Media', 1, 'spring', 17, 17),
    ('Math_Intensive_Media', 2, 'fall', 18, 18),
    ('Math_Intensive_Media', 2, 'spring', 17, 17),
    ('Math_Intensive_Media', 3, 'fall', 19, 19),
    ('Math_Intensive_Media', 3, 'spring', 18, 18),
    ('Math_Intensive_Media', 4, 'fall', 17, 17),
    ('Math_Intensive_Media', 4, 'spring', 19, 19),
    ('Math_Intensive_Bigdata', 1, 'fall', 10, 10),
    ('Math_Intensive_Bigdata', 1, 'spring', 17, 17),
    ('Math_Intensive_Bigdata', 2, 'fall', 18, 18),
    ('Math_Intensive_Bigdata', 2, 'spring', 17, 17),
    ('Math_Intensive_Bigdata', 3, 'fall', 19, 19),
    ('Math_Intensive_Bigdata', 3, 'spring', 18, 18),
    ('Math_Intensive_Bigdata', 4, 'fall', 17, 17),
    ('Math_Intensive_Bigdata', 4, 'spring', 19, 19),
    ('Science_Intensive_General', 1, 'fall', 6, 6),
    ('Science_Intensive_General', 1, 'spring', 18, 18),
    ('Science_Intensive_General', 2, 'fall', 19, 19),
    ('Science_Intensive_General', 2, 'spring', 19, 19),
    ('Science_Intensive_General', 3, 'fall', 19, 19),
    ('Science_Intensive_General', 3, 'spring', 18, 18),
    ('Science_Intensive_General', 4, 'fall', 17, 17),
    ('Science_Intensive_General', 4, 'spring', 19, 19),
    ('Science_ENGL1_General', 1, 'fall', 13, 13),
    ('Science_ENGL1_General', 1, 'spring', 19, 19),
    ('Science_ENGL1_General', 2, 'fall', 19, 19),
    ('Science_ENGL1_General', 2, 'spring', 17, 17),
    ('Science_ENGL1_General', 3, 'fall', 19, 19),
    ('Science_ENGL1_General', 3, 'spring', 18, 18),
    ('Science_ENGL1_General', 4, 'fall', 17, 17),
    ('Science_ENGL1_General', 4, 'spring', 13, 13),
    ('Math_ENGL1_General', 1, 'fall', 18, 18),
    ('Math_ENGL1_General', 1, 'spring', 18, 18),
    ('Math_ENGL1_General', 2, 'fall', 18, 18),
    ('Math_ENGL1_General', 2, 'spring', 17, 17),
    ('Math_ENGL1_General', 3, 'fall', 16, 16),
    ('Math_ENGL1_General', 3, 'spring', 18, 18),
    ('Math_ENGL1_General', 4, 'fall', 17, 17),
    ('Math_ENGL1_General', 4, 'spring', 13, 13),
    ('Math_Intensive_General', 1, 'fall', 10, 10),
    ('Math_Intensive_General', 1, 'spring', 17, 17),
    ('Math_Intensive_General', 2, 'fall', 18, 18),
    ('Math_Intensive_General', 2, 'spring', 17, 17),
    ('Math_Intensive_General', 3, 'fall', 19, 19),
    ('Math_Intensive_General', 3, 'spring', 18, 18),
    ('Math_Intensive_General', 4, 'fall', 17, 17),
    ('Math_Intensive_General', 4, 'spring', 19, 19)
  ) AS e (source_sheet, study_year, term_type, printed_total, stored_total)
  WHERE e.stored_total <> (
    SELECT coalesce(sum(c.credits), 0) + 3 * count(ps.elective_pool_id)
    FROM plan_slot ps
    JOIN plan_template pt ON pt.id = ps.plan_template_id
    LEFT JOIN course c ON c.id = ps.course_id
    WHERE pt.source_sheet = e.source_sheet AND ps.study_year = e.study_year AND ps.term_type = e.term_type
  )
    OR e.printed_total - e.stored_total <> CASE
      WHEN e.source_sheet IN ('Science_ENGL1_Media', 'Math_ENGL1_Media') AND e.study_year = 4 AND e.term_type = 'fall' THEN 3
      ELSE 0
    END;

  -- one gen-ed box per old template, at the "XXXX XXX" place of its sheet (general: of its Big Data sheet)
  SELECT count(*) INTO bad_gen_ed_count
  FROM (VALUES
    ('Science_Intensive_Media', 4, 'spring', 6),
    ('Science_Intensive_bigdata', 4, 'spring', 6),
    ('Math_Intensive_Media', 4, 'spring', 6),
    ('Math_Intensive_Bigdata', 4, 'spring', 6),
    ('Science_ENGL1_Media', 4, 'spring', 1),
    ('Math_ENGL1_Media', 4, 'spring', 1),
    ('Science_ENGL1_Bigdata', 4, 'fall', 6),
    ('Math_ENGL1_Bigdata', 4, 'fall', 6),
    ('Science_Intensive_General', 4, 'spring', 6),
    ('Math_Intensive_General', 4, 'spring', 6),
    ('Science_ENGL1_General', 4, 'fall', 6),
    ('Math_ENGL1_General', 4, 'fall', 6)
  ) AS e (source_sheet, study_year, term_type, position)
  WHERE (
    SELECT string_agg(ps.study_year || '|' || ps.term_type || '|' || ps.position, ',')
    FROM plan_slot ps
    JOIN plan_template pt ON pt.id = ps.plan_template_id
    JOIN elective_pool ep ON ep.id = ps.elective_pool_id
    WHERE pt.source_sheet = e.source_sheet AND ep.name = 'General education elective'
  ) IS DISTINCT FROM e.study_year || '|' || e.term_type || '|' || e.position;

  -- Science_ENGL1_Media and Math_ENGL1_Media: the B43 NSCI 102 row is gone, B30 (Year 3 Fall #4) is the only one
  SELECT count(*) INTO bad_nsci_count
  FROM (VALUES ('Science_ENGL1_Media'), ('Math_ENGL1_Media')) AS e (source_sheet)
  WHERE (
    SELECT string_agg(ps.study_year || '|' || ps.term_type || '|' || ps.position, ',')
    FROM plan_slot ps
    JOIN plan_template pt ON pt.id = ps.plan_template_id
    JOIN course c ON c.id = ps.course_id
    WHERE pt.source_sheet = e.source_sheet AND c.code = 'NSCI 102'
  ) IS DISTINCT FROM '3|fall|4'
    OR EXISTS (
      SELECT 1
      FROM plan_slot ps
      JOIN plan_template pt ON pt.id = ps.plan_template_id
      WHERE pt.source_sheet = e.source_sheet AND ps.study_year = 4 AND ps.term_type = 'fall' AND ps.position = 6
    );


  WITH pair (general_sheet, big_data_sheet) AS (
    VALUES
      ('Science_Intensive_General', 'Science_Intensive_bigdata'),
      ('Science_ENGL1_General', 'Science_ENGL1_Bigdata'),
      ('Math_ENGL1_General', 'Math_ENGL1_Bigdata'),
      ('Math_Intensive_General', 'Math_Intensive_Bigdata')
  ),
  box AS (
    SELECT pt.source_sheet, ps.study_year, ps.term_type, ps.position, coalesce(c.code, ep.name) AS content
    FROM plan_slot ps
    JOIN plan_template pt ON pt.id = ps.plan_template_id
    LEFT JOIN course c ON c.id = ps.course_id
    LEFT JOIN elective_pool ep ON ep.id = ps.elective_pool_id
  ),
  only_big_data AS (
    SELECT pair.general_sheet, x.content
    FROM pair
    CROSS JOIN LATERAL (
      SELECT b.study_year, b.term_type, b.position, b.content FROM box b WHERE b.source_sheet = pair.big_data_sheet
      EXCEPT
      SELECT g.study_year, g.term_type, g.position, g.content FROM box g WHERE g.source_sheet = pair.general_sheet
    ) x
  ),
  only_general AS (
    SELECT pair.general_sheet, x.content
    FROM pair
    CROSS JOIN LATERAL (
      SELECT g.study_year, g.term_type, g.position, g.content FROM box g WHERE g.source_sheet = pair.general_sheet
      EXCEPT
      SELECT b.study_year, b.term_type, b.position, b.content FROM box b WHERE b.source_sheet = pair.big_data_sheet
    ) x
  )
  SELECT count(*) INTO bad_copy_count
  FROM pair
  WHERE (SELECT string_agg(o.content, ',' ORDER BY o.content) FROM only_big_data o WHERE o.general_sheet = pair.general_sheet)
      IS DISTINCT FROM 'Big Data track technical elective,CSCI 461,CSCI 467'
    OR (SELECT count(*) FROM only_general o WHERE o.general_sheet = pair.general_sheet AND o.content = 'General track elective') <> 3
    OR (SELECT count(*) FROM only_general o WHERE o.general_sheet = pair.general_sheet) <> 3;

  IF total_count <> 552 OR course_count <> 520 OR pool_count <> 32 THEN
    RAISE EXCEPTION 'Expected 552 old plan slots (520 course, 32 pool), found % (% course, % pool)',
      total_count, course_count, pool_count;
  END IF;

  IF bad_template_count > 0 THEN
    RAISE EXCEPTION '% old plan templates do not have their expected slot count', bad_template_count;
  END IF;

  IF requisite_count <> 1 THEN
    RAISE EXCEPTION 'Expected the requisite CSCI 207 -> CSCI 112 once, found %', requisite_count;
  END IF;

  IF y2_credits <> 19 OR y2_ecen <> 1 THEN
    RAISE EXCEPTION 'Science_Intensive_bigdata year 2 fall: expected 19 credits with ECEN 101C, found % credits, % ECEN 101C', y2_credits, y2_ecen;
  END IF;

  IF bad_term_count > 0 THEN
    RAISE EXCEPTION '% old plan terms do not match their expected stored credit total', bad_term_count;
  END IF;

  IF bad_gen_ed_count > 0 THEN
    RAISE EXCEPTION '% old plan templates do not have exactly one General education elective box at their "XXXX XXX" place', bad_gen_ed_count;
  END IF;

  IF bad_nsci_count > 0 THEN
    RAISE EXCEPTION '% of Science_ENGL1_Media and Math_ENGL1_Media do not have NSCI 102 only at Year 3 Fall #4 with Year 4 Fall #6 empty', bad_nsci_count;
  END IF;

  IF bad_copy_count > 0 THEN
    RAISE EXCEPTION '% general plan templates are not their Big Data sheet with the 3 track boxes replaced by 3 general boxes', bad_copy_count;
  END IF;
END $$;
