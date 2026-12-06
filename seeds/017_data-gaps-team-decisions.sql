-- data_gap: gaps answered by the team decisions of 2026-11-27 (BRIEF.md §6), applied in
-- seeds 001, 008 and 009 and, for CSCI 459/469 in the Media/Big Data pools and the training cap
-- flags, in seeds 005, 008 and 010 on 2026-11-28; and of 2026-11-28 (Omar: the general track pool
-- and plan templates, applied in seeds 002, 010 and 012; the workbook-only course flags, the
-- provisional cap, and the MATH 302 inference, applied in seeds 008 and 011; the graduating row
-- before the low-GPA row, CSCI 495/496 99 credits, MATH 001 0 credits and the MATH 111 tutorial,
-- applied in seeds 001, 008, 009 and 016); and of 2026-11-29 (Omar: CSCI 221 is one 4-credit
-- course; MATH 001 has lecture 2 and tutorial 2, applied in seed 016); and the old_cs
-- prerequisites of 2026-11-28 (Omar: CSCI 313, 305 and 404 -> CSCI 217, CSCI 415 -> CSCI 419 +
-- CSCI 311, CSCI 467 -> CSCI 322 + CSCI 305, CSCI 221 -> PHYS 101, CSCI 471 -> CSCI 208,
-- CSCI 475 -> CSCI 315, CSCI 479 -> CSCI 102, every other table reading stays as seeded, applied
-- in seed 009: the remaining 25 old_prereq_conflict_* gaps); and of 2026-11-28 again (Omar: the
-- general-education elective pool and its "XXXX XXX" slots, one NSCI 102 slot on the two Media ENGL1 sheets,
-- applied in seeds 010 and 012; and gaps decided as already correct or with no change needed); and the same-course
-- pairs (team decision (Omar, 2026-11-28): CSCI 201 / CSCI 102, CSCI 304 / CSCI 208, CSCI 404 / CSCI 305,
-- PHYS 101 / PHYS 101C and ECEN 101 / ECEN 101C are one course each, stored under the sheet code; the table-code
-- rows deleted: team decision (Omar, 2026-12-05); applied in seeds 008, 009 and 016 and the enrollment loader:
-- old_sheet_vs_table_codes). Their text lives in the files that own them (003, 011, 013, 014);
-- this file only sets their status, and it is the only seed that changes an existing status.
-- Runs after every data_gap seed. A gap reopened by an admin is resolved again on the next
-- db:seed, because the decision is part of the seeded reference data.
UPDATE data_gap SET
  status = 'resolved',
  updated_at = now()
WHERE category IN (
    'credit_cap_cgpa_3_0_to_3_3',
    'old_senior_threshold',
    'old_senior_standing_course',
    'old_prereq_conflict_csci_490',
    'old_prereq_conflict_csci_467',
    'old_core_course_count',
    'old_general_track_elective_pool',
    'old_general_track_plan_template',
    'media_elective_csci_459',
    'big_data_elective_csci_469',
    'training_registration_cap',
    'project_management_code',
    'old_prereq_conflict_csci_207',
    'old_sheet_only_csci_112',
    'old_sheet_only_codes',
    'old_track_elective_count',
    'old_math_302_unknown',
    'old_csci_221l_lab',
    'old_math_001_credits',
    'credit_cap_low_gpa_vs_graduating',
    'old_prereq_conflict_csci_221',
    'old_prereq_conflict_csci_313',
    'old_prereq_conflict_csci_404',
    'old_prereq_conflict_csci_471',
    'old_prereq_conflict_csci_475',
    'old_prereq_conflict_csci_479',
    'old_prereq_conflict_csci_205',
    'old_prereq_conflict_csci_217',
    'old_prereq_conflict_csci_304',
    'old_prereq_conflict_csci_311',
    'old_prereq_conflict_csci_322',
    'old_prereq_conflict_csci_451',
    'old_prereq_conflict_csci_452',
    'old_prereq_conflict_csci_455',
    'old_prereq_conflict_csci_456',
    'old_prereq_conflict_csci_457',
    'old_prereq_conflict_csci_458',
    'old_prereq_conflict_csci_459',
    'old_prereq_conflict_csci_462',
    'old_prereq_conflict_csci_463',
    'old_prereq_conflict_csci_464',
    'old_prereq_conflict_csci_465',
    'old_prereq_conflict_csci_469',
    'old_prereq_conflict_ecen_101',
    'old_prereq_conflict_phys_101',
    'old_gen_ed_elective_pool',
    'old_plan_nsci_102_twice',
    'old_csci_322_credits',
    'old_csci_490_credits',
    'new_training_project_credits',
    'confirmed_equivalences',
    'new_training_project_components',
    'new_engl_univ_regulations',
    'new_other_programs_not_seeded',
    'old_school_certificate_placement',
    'new_school_certificate_prereq',
    'old_first_year',
    'repeat_after_w_or_inc',
    'official_class_size',
    'new_csc_493_87_credits',
    'old_sheet_vs_table_codes'
  )
  AND status <> 'resolved';

-- check: the 61 categories exist once each and are resolved, and so are all 28 old_prereq_conflict_* gaps
DO $$
DECLARE
  resolved_count integer;
BEGIN
  SELECT count(*) INTO resolved_count
  FROM data_gap d
  WHERE d.category IN (
      'credit_cap_cgpa_3_0_to_3_3',
      'old_senior_threshold',
      'old_senior_standing_course',
      'old_prereq_conflict_csci_490',
      'old_prereq_conflict_csci_467',
      'old_core_course_count',
      'old_general_track_elective_pool',
      'old_general_track_plan_template',
      'media_elective_csci_459',
      'big_data_elective_csci_469',
      'training_registration_cap',
      'project_management_code',
      'old_prereq_conflict_csci_207',
      'old_sheet_only_csci_112',
      'old_sheet_only_codes',
      'old_track_elective_count',
      'old_math_302_unknown',
      'old_csci_221l_lab',
      'old_math_001_credits',
      'credit_cap_low_gpa_vs_graduating',
      'old_prereq_conflict_csci_221',
      'old_prereq_conflict_csci_313',
      'old_prereq_conflict_csci_404',
      'old_prereq_conflict_csci_471',
      'old_prereq_conflict_csci_475',
      'old_prereq_conflict_csci_479',
      'old_prereq_conflict_csci_205',
      'old_prereq_conflict_csci_217',
      'old_prereq_conflict_csci_304',
      'old_prereq_conflict_csci_311',
      'old_prereq_conflict_csci_322',
      'old_prereq_conflict_csci_451',
      'old_prereq_conflict_csci_452',
      'old_prereq_conflict_csci_455',
      'old_prereq_conflict_csci_456',
      'old_prereq_conflict_csci_457',
      'old_prereq_conflict_csci_458',
      'old_prereq_conflict_csci_459',
      'old_prereq_conflict_csci_462',
      'old_prereq_conflict_csci_463',
      'old_prereq_conflict_csci_464',
      'old_prereq_conflict_csci_465',
      'old_prereq_conflict_csci_469',
      'old_prereq_conflict_ecen_101',
      'old_prereq_conflict_phys_101',
      'old_gen_ed_elective_pool',
      'old_plan_nsci_102_twice',
      'old_csci_322_credits',
      'old_csci_490_credits',
      'new_training_project_credits',
      'confirmed_equivalences',
      'new_training_project_components',
      'new_engl_univ_regulations',
      'new_other_programs_not_seeded',
      'old_school_certificate_placement',
      'new_school_certificate_prereq',
      'old_first_year',
      'repeat_after_w_or_inc',
      'official_class_size',
      'new_csc_493_87_credits',
      'old_sheet_vs_table_codes'
    )
    AND d.status = 'resolved';

  IF resolved_count <> 61 OR (
    SELECT count(*) FROM data_gap d
    WHERE d.category IN (
      'credit_cap_cgpa_3_0_to_3_3',
      'old_senior_threshold',
      'old_senior_standing_course',
      'old_prereq_conflict_csci_490',
      'old_prereq_conflict_csci_467',
      'old_core_course_count',
      'old_general_track_elective_pool',
      'old_general_track_plan_template',
      'media_elective_csci_459',
      'big_data_elective_csci_469',
      'training_registration_cap',
      'project_management_code',
      'old_prereq_conflict_csci_207',
      'old_sheet_only_csci_112',
      'old_sheet_only_codes',
      'old_track_elective_count',
      'old_math_302_unknown',
      'old_csci_221l_lab',
      'old_math_001_credits',
      'credit_cap_low_gpa_vs_graduating',
      'old_prereq_conflict_csci_221',
      'old_prereq_conflict_csci_313',
      'old_prereq_conflict_csci_404',
      'old_prereq_conflict_csci_471',
      'old_prereq_conflict_csci_475',
      'old_prereq_conflict_csci_479',
      'old_prereq_conflict_csci_205',
      'old_prereq_conflict_csci_217',
      'old_prereq_conflict_csci_304',
      'old_prereq_conflict_csci_311',
      'old_prereq_conflict_csci_322',
      'old_prereq_conflict_csci_451',
      'old_prereq_conflict_csci_452',
      'old_prereq_conflict_csci_455',
      'old_prereq_conflict_csci_456',
      'old_prereq_conflict_csci_457',
      'old_prereq_conflict_csci_458',
      'old_prereq_conflict_csci_459',
      'old_prereq_conflict_csci_462',
      'old_prereq_conflict_csci_463',
      'old_prereq_conflict_csci_464',
      'old_prereq_conflict_csci_465',
      'old_prereq_conflict_csci_469',
      'old_prereq_conflict_ecen_101',
      'old_prereq_conflict_phys_101',
      'old_gen_ed_elective_pool',
      'old_plan_nsci_102_twice',
      'old_csci_322_credits',
      'old_csci_490_credits',
      'new_training_project_credits',
      'confirmed_equivalences',
      'new_training_project_components',
      'new_engl_univ_regulations',
      'new_other_programs_not_seeded',
      'old_school_certificate_placement',
      'new_school_certificate_prereq',
      'old_first_year',
      'repeat_after_w_or_inc',
      'official_class_size',
      'new_csc_493_87_credits',
      'old_sheet_vs_table_codes'
    )
  ) <> 61 THEN
    RAISE EXCEPTION 'Expected the 61 team-decision data gaps once each, all resolved (found % resolved)', resolved_count;
  END IF;

  IF (SELECT count(*) FROM data_gap d WHERE left(d.category, 20) = 'old_prereq_conflict_' AND d.status = 'resolved') <> 28
    OR (SELECT count(*) FROM data_gap d WHERE left(d.category, 20) = 'old_prereq_conflict_') <> 28 THEN
    RAISE EXCEPTION 'Expected all 28 old_prereq_conflict_* data gaps resolved';
  END IF;
END $$;
