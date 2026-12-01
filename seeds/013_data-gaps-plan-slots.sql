-- data_gap found while seeding the old plan slots (follow-up of Part B; owner decision 2026-10-15), and
-- old_general_track_elective_credits (team decision (Omar, 2026-12-01): 3 General track boxes, 9 credits).
-- Same pattern as 003: update existing rows by category (status is not touched), then insert missing ones as open.
WITH v (category, affected_entity, description, source_reference, notes) AS (
  VALUES
  ('old_sheet_vs_table_codes', 'requisite, course', 'The old course tables name CSCI 304, CSCI 201, CSCI 404, PHYS 101, and ECEN 101; the study-plan sheets place CSCI 208, CSCI 102, CSCI 305, PHYS 101C, and ECEN 101C instead (pairs CSCI 304 / CSCI 208, CSCI 201 / CSCI 102, CSCI 404 / CSCI 305, PHYS 101 / PHYS 101C, ECEN 101 / ECEN 101C). The table names the first code of each pair and the sheets place the second; nobody has confirmed that they are the same course. Seed 009 stays as the table wrote it: no OR group and no course_equivalence row. A requisite in this gap is unresolved (prerequisite_code_conflict): p is null and the student stays out of the headcount; it is not "prerequisite failed".', 'Old CS bylaw course tables, pp.19-21; CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media: CSCI 208 H18, CSCI 102 B8, CSCI 305 H28, PHYS 101C H6, ECEN 101C B16', 'Current value: 009 requires CSCI 304 for CSCI 315, CSCI 417, CSCI 419, CSCI 451, CSCI 461, and CSCI 464; CSCI 201 for CSCI 205; PHYS 101 for ECEN 101 and CSCI 221 (CSCI 221: team decision (Omar, 2026-11-28)); and ECEN 101 for CSCI 472. No sheet places CSCI 304, CSCI 201, CSCI 404, PHYS 101, or ECEN 101. Team decision (Omar, 2026-11-28) took CSCI 415 (now CSCI 419 and CSCI 311), CSCI 471 (now CSCI 208) and CSCI 479 (now CSCI 102) off this list; CSCI 404 and its twin CSCI 305 both require CSCI 217.'),
  ('old_plan_nsci_102_twice', 'plan_slot', 'NSCI 102 is printed twice on Science_ENGL1_Media and on Math_ENGL1_Media: year 3 fall (B30) and year 4 fall (B43). These two sheets sum to 138 credits instead of 135 (their footers print 138), and no source says which cell is the extra one.', 'CS-StudyPlan_Sep 24.xlsx, sheets Science_ENGL1_Media (B30, B43, D55) and Math_ENGL1_Media (B30, B43, D54); team decision (Omar, 2026-11-28)', 'Resolved by team decision (Omar, 2026-11-28): one NSCI 102 slot is kept, B30 (Year 3 Fall #4, where the Big Data sheet of the pair has it); B43 (Year 4 Fall #6, the cell where the Big Data sheet prints "XXXX XXX") gets no slot. Current value: one NSCI 102 slot (Year 3 Fall #4) on each of the 2 templates (012), which deletes the B43 row from databases seeded before; Year 4 Fall stores 14 credits (printed 17) and each template stores 135.'),
  ('old_general_track_elective_credits', 'elective_pool, plan_slot', 'Old bylaw pp.21-22 and p.30 list 12 credit hours of General track electives, but the official Media and Big Data sheets give each track 9 track credits within 135. General plans use 3 boxes (9 credits) until the doctor confirms.', 'CS Old Bylaws.pdf, course tables, pp.21-22 ("Computer Science General Track Elective Requirements 12 credit hours"); elective list, p.30 ("Electives - General Track"); Art. 18, p.12 (135 credits); CS-StudyPlan_Sep 24.xlsx, the 8 sheets (3 track boxes of 3 credits each: H32 or H30, B43 or B40 on Media and H38 on Big Data, and H41); team decision (Omar, 2026-12-01)', 'Current value: the pool "General track elective" (010) fills 3 boxes on each of the 4 general templates (012), in the places of the Big Data track boxes CSCI 461, CSCI 467 and the technical elective (Year 3 Spring position 6 on the Intensive templates or 4 on the ENGL1 templates, Year 4 Spring positions 1 and 4), and each general template stores 135 credits (team decision (Omar, 2026-12-01); old_general_track_big_data_copy). Open until the doctor confirms 9 or 12 general track credits.')
)
UPDATE data_gap d SET
  description = v.description,
  affected_entity = v.affected_entity,
  source_reference = v.source_reference,
  notes = v.notes,
  updated_at = now()
FROM v
WHERE d.category = v.category;

-- data_gap: insert rows whose category does not exist yet
WITH v (category, affected_entity, description, source_reference, notes) AS (
  VALUES
  ('old_sheet_vs_table_codes', 'requisite, course', 'The old course tables name CSCI 304, CSCI 201, CSCI 404, PHYS 101, and ECEN 101; the study-plan sheets place CSCI 208, CSCI 102, CSCI 305, PHYS 101C, and ECEN 101C instead (pairs CSCI 304 / CSCI 208, CSCI 201 / CSCI 102, CSCI 404 / CSCI 305, PHYS 101 / PHYS 101C, ECEN 101 / ECEN 101C). The table names the first code of each pair and the sheets place the second; nobody has confirmed that they are the same course. Seed 009 stays as the table wrote it: no OR group and no course_equivalence row. A requisite in this gap is unresolved (prerequisite_code_conflict): p is null and the student stays out of the headcount; it is not "prerequisite failed".', 'Old CS bylaw course tables, pp.19-21; CS-StudyPlan_Sep 24.xlsx, sheet Science_Intensive_Media: CSCI 208 H18, CSCI 102 B8, CSCI 305 H28, PHYS 101C H6, ECEN 101C B16', 'Current value: 009 requires CSCI 304 for CSCI 315, CSCI 417, CSCI 419, CSCI 451, CSCI 461, and CSCI 464; CSCI 201 for CSCI 205; PHYS 101 for ECEN 101 and CSCI 221 (CSCI 221: team decision (Omar, 2026-11-28)); and ECEN 101 for CSCI 472. No sheet places CSCI 304, CSCI 201, CSCI 404, PHYS 101, or ECEN 101. Team decision (Omar, 2026-11-28) took CSCI 415 (now CSCI 419 and CSCI 311), CSCI 471 (now CSCI 208) and CSCI 479 (now CSCI 102) off this list; CSCI 404 and its twin CSCI 305 both require CSCI 217.'),
  ('old_plan_nsci_102_twice', 'plan_slot', 'NSCI 102 is printed twice on Science_ENGL1_Media and on Math_ENGL1_Media: year 3 fall (B30) and year 4 fall (B43). These two sheets sum to 138 credits instead of 135 (their footers print 138), and no source says which cell is the extra one.', 'CS-StudyPlan_Sep 24.xlsx, sheets Science_ENGL1_Media (B30, B43, D55) and Math_ENGL1_Media (B30, B43, D54); team decision (Omar, 2026-11-28)', 'Resolved by team decision (Omar, 2026-11-28): one NSCI 102 slot is kept, B30 (Year 3 Fall #4, where the Big Data sheet of the pair has it); B43 (Year 4 Fall #6, the cell where the Big Data sheet prints "XXXX XXX") gets no slot. Current value: one NSCI 102 slot (Year 3 Fall #4) on each of the 2 templates (012), which deletes the B43 row from databases seeded before; Year 4 Fall stores 14 credits (printed 17) and each template stores 135.'),
  ('old_general_track_elective_credits', 'elective_pool, plan_slot', 'Old bylaw pp.21-22 and p.30 list 12 credit hours of General track electives, but the official Media and Big Data sheets give each track 9 track credits within 135. General plans use 3 boxes (9 credits) until the doctor confirms.', 'CS Old Bylaws.pdf, course tables, pp.21-22 ("Computer Science General Track Elective Requirements 12 credit hours"); elective list, p.30 ("Electives - General Track"); Art. 18, p.12 (135 credits); CS-StudyPlan_Sep 24.xlsx, the 8 sheets (3 track boxes of 3 credits each: H32 or H30, B43 or B40 on Media and H38 on Big Data, and H41); team decision (Omar, 2026-12-01)', 'Current value: the pool "General track elective" (010) fills 3 boxes on each of the 4 general templates (012), in the places of the Big Data track boxes CSCI 461, CSCI 467 and the technical elective (Year 3 Spring position 6 on the Intensive templates or 4 on the ENGL1 templates, Year 4 Spring positions 1 and 4), and each general template stores 135 credits (team decision (Omar, 2026-12-01); old_general_track_big_data_copy). Open until the doctor confirms 9 or 12 general track credits.')
)
INSERT INTO data_gap (
  category,
  description,
  affected_entity,
  status,
  source_reference,
  notes
)
SELECT
  v.category,
  v.description,
  v.affected_entity,
  'open',
  v.source_reference,
  v.notes
FROM v
WHERE NOT EXISTS (
  SELECT 1 FROM data_gap d WHERE d.category = v.category
);

-- check: the 3 plan-slot data gaps exist once each, and no category twice in data_gap
DO $$
DECLARE
  gap_count integer;
  duplicate_count integer;
BEGIN
  SELECT count(*) INTO gap_count FROM data_gap d WHERE d.category IN ('old_sheet_vs_table_codes', 'old_plan_nsci_102_twice', 'old_general_track_elective_credits');

  SELECT count(*) INTO duplicate_count
  FROM (
    SELECT 1
    FROM data_gap d
    GROUP BY d.category
    HAVING count(*) > 1
  ) x;

  IF gap_count <> 3 THEN
    RAISE EXCEPTION 'Expected 3 plan-slot data gaps, found %', gap_count;
  END IF;

  IF duplicate_count > 0 THEN
    RAISE EXCEPTION '% data_gap categories occur more than once', duplicate_count;
  END IF;
END $$;
