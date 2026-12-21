import test from "node:test";
import assert from "node:assert/strict";
import {
  FORECAST_CLASS_SIZES,
  componentsForSizing,
  assertCutoffPrecedesTarget,
  applyStudentCreditCap,
  aggregateCourseForecast,
  evaluateForecastPair,
  probabilityFromPrerequisiteGroups,
  calculateCgpa,
  calculateClassSizes,
  calculateImpliedSections,
  calculatePassedCredits,
  computeBehindPlanRates,
  forecastRange,
  forecastReviewReasons,
  countRegularSemestersBeforeTarget,
  isWithinFirstYear,
  planningPosition,
  deriveAttemptState,
  evaluateRequisites,
  termOrder,
  matchCreditLimit,
} from "../src/services/forecastRulesEngine.utils.js";

test("term ordering is spring, summer, fall within a calendar year", () => {
  assert.ok(termOrder({ academic_year: 2026, term_type: "spring" }) < termOrder({ academic_year: 2026, term_type: "summer" }));
  assert.ok(termOrder({ academic_year: 2026, term_type: "summer" }) < termOrder({ academic_year: 2026, term_type: "fall" }));
  assert.ok(termOrder({ academic_year: 2026, term_type: "fall" }) < termOrder({ academic_year: 2027, term_type: "spring" }));
  assert.throws(() => assertCutoffPrecedesTarget(
    { academic_year: 2026, term_type: "fall" },
    { academic_year: 2026, term_type: "spring" },
  ), { code: "FORECAST_CUTOFF_NOT_BEFORE_TARGET" });
});

test("letter mapping treats F, W and INC as not passed", () => {
  assert.equal(deriveAttemptState("A-"), "passed");
  assert.equal(deriveAttemptState("TR"), "passed");
  assert.equal(deriveAttemptState("F"), "failed");
  assert.equal(deriveAttemptState("W"), "withdrawn");
  assert.equal(deriveAttemptState("WF"), "withdrawn");
  assert.equal(deriveAttemptState("WP"), "withdrawn");
  assert.equal(deriveAttemptState("INC"), "unresolved");
  assert.equal(deriveAttemptState("", true), "active");
  assert.equal(deriveAttemptState("", false), "unresolved");
});

test("passed credits count each course once and exclude non-degree courses", () => {
  const attempts = [
    { course_id: 1, attempt_state: "passed", credits: 3, counts_toward_degree: true },
    { course_id: 1, attempt_state: "passed", credits: 3, counts_toward_degree: true },
    { course_id: 2, attempt_state: "failed", credits: 4, counts_toward_degree: true },
    { course_id: 3, attempt_state: "passed", credits: 2, counts_toward_degree: false },
    { course_id: 4, attempt_state: "passed", credits: 3, counts_toward_degree: true },
  ];
  assert.equal(calculatePassedCredits(attempts), 6);
  assert.equal(calculatePassedCredits(attempts, (id) => id === 4 ? 1 : id), 3);
});

test("CGPA uses the best grade per course and only GPA-counting credits", () => {
  const attempts = [
    { course_id: 1, grade_points: 2, credits: 3, counts_in_gpa: true },
    { course_id: 1, grade_points: 4, credits: 3, counts_in_gpa: true },
    { course_id: 2, grade_points: 3, credits: 3, counts_in_gpa: true },
    { course_id: 3, grade_points: 4, credits: 3, counts_in_gpa: false },
  ];
  assert.equal(calculateCgpa(attempts), 3.5);
  assert.equal(calculateCgpa([]), null);
});

test("requisites are AND within groups and OR between groups", () => {
  const reqs = [
    { group_number: 1, requisite_type: "course", required_course_id: 10 },
    { group_number: 1, requisite_type: "credits", min_credits_passed: 30 },
    { group_number: 2, requisite_type: "course", required_course_id: 20 },
  ];
  assert.equal(evaluateRequisites(reqs, { passedCourseIds: [10], passedCredits: 35 }), "satisfied");
  assert.equal(evaluateRequisites(reqs, { passedCourseIds: [10], passedCredits: 20 }), "not_satisfied");
  assert.equal(evaluateRequisites([
    { group_number: 1, requisite_type: "placement", placement_code: "unknown" },
  ], { passedCourseIds: [], passedCredits: 0 }), "unresolved");
});

test("class sizes and implied sections follow the team's configured sizes", () => {
  const sizes = calculateClassSizes([
    { component_type: "lecture" },
    { component_type: "tutorial" },
    { component_type: "lab", lab_kind: "physics_circuits" },
  ]);
  assert.deepEqual(sizes, { lecture: 60, tutorial: 30, lab: 15 });
  assert.equal(calculateImpliedSections("2.05", sizes.lecture), 1);
  assert.equal(calculateImpliedSections(0, null), null);
  assert.equal(calculateImpliedSections(61, 60), 2);
});


test("first year is the first two regular semesters, excluding summer", () => {
  const attempts = [
    { academic_year: 2025, term_type: "fall" },
    { academic_year: 2026, term_type: "spring" },
    { academic_year: 2026, term_type: "summer" },
  ];
  const thirdRegularSemester = { academic_year: 2026, term_type: "fall" };
  assert.equal(countRegularSemestersBeforeTarget(attempts, thirdRegularSemester), 2);
  assert.equal(isWithinFirstYear(attempts, thirdRegularSemester), false);
  assert.equal(isWithinFirstYear(attempts, { academic_year: 2026, term_type: "spring" }), true);
  assert.equal(isWithinFirstYear(attempts, { academic_year: 2026, term_type: "summer" }), false);
});

test("class sizes come from the configuration passed in", () => {
  const config = { lecture: 80, tutorial: 25, computingLab: 20, physicsOrCircuitsLab: 10 };
  const sizes = calculateClassSizes(
    [{ component_type: "lecture" }, { component_type: "lab", lab_kind: "computing" }],
    config,
  );
  assert.deepEqual(sizes, { lecture: 80, tutorial: null, lab: 20 });
  const row = aggregateCourseForecast(
    [{ p: 1 }, { p: 1 }],
    [{ component_type: "lecture" }],
    { classSizes: config },
  );
  assert.equal(row.lecture_class_size, 80);
});

test("a summer term belongs to the study year whose spring it follows", () => {
  const attempts = [
    { academic_year: 2025, term_type: "fall" },
    { academic_year: 2026, term_type: "spring" },
  ];
  const at = (term_type) => planningPosition(attempts, { academic_year: 2026, term_type });
  assert.equal(at("summer").study_year, 1);
  assert.equal(at("fall").study_year, 2);
  assert.equal(planningPosition([], { academic_year: 2026, term_type: "summer" }).study_year, 1);
});

test("credit prerequisites use inclusive thresholds of 87 and 99", () => {
  assert.equal(evaluateRequisites([
    { group_number: 1, requisite_type: "credits", min_credits_passed: 87 },
  ], { passedCredits: 87 }), "satisfied");
  assert.equal(evaluateRequisites([
    { group_number: 1, requisite_type: "credits", min_credits_passed: 99 },
  ], { passedCredits: 98 }), "not_satisfied");
  assert.equal(evaluateRequisites([
    { group_number: 1, requisite_type: "credits", min_credits_passed: 99 },
  ], { passedCredits: 99 }), "satisfied");
});


test("Table 10: rules 5, 6 and 4 produce 1.00, 0.80 and 0.25", () => {
  const a = evaluateForecastPair({
    studentId: "A", courseId: 1, bylawCode: "old_cs", targetTermType: "fall",
    slot: { termType: "fall" }, eligibleNow: true,
  });
  const b = evaluateForecastPair({
    studentId: "B", courseId: 2, bylawCode: "old_cs", targetTermType: "fall",
    slot: { termType: "fall" }, eligibleNow: false, availableIfInProgressPass: true,
    prerequisites: [[{ requisite_type: "course", required_course_id: 10 }]],
    prerequisiteStates: { 10: "in_progress" }, prerequisitePassRates: { 10: 0.8 },
    prerequisiteAttemptCounts: { 10: 30 },
  });
  const c = evaluateForecastPair({
    studentId: "C", courseId: 3, bylawCode: "old_cs", targetTermType: "fall",
    targetIsNextTerm: true, attempts: [{ courseId: 3, attemptState: "active" }],
    historicalFailRate: 0.25, historyAttemptCount: 30,
  });
  assert.equal(a.ruleNumber, 5);
  assert.equal(a.p, 1);
  assert.equal(b.ruleNumber, 6);
  assert.equal(b.p, 0.8);
  assert.equal(c.ruleNumber, 4);
  assert.equal(c.p, 0.25);
  assert.equal(a.p + b.p + c.p, 2.05);
  assert.equal(calculateImpliedSections(2.05, 60), 1);
});

test("prerequisite probabilities multiply within AND groups and combine OR groups", () => {
  const groups = [
    [{ requisite_type: "course", required_course_id: 1 }, { requisite_type: "course", required_course_id: 2 }],
    [{ requisite_type: "course", required_course_id: 3 }],
  ];
  const p = probabilityFromPrerequisiteGroups(groups, { 1: 0.8, 2: 0.5, 3: 0.4 }, {
    1: "in_progress", 2: "in_progress", 3: "in_progress",
  });
  assert.equal(p, 1 - (1 - 0.4) * (1 - 0.4));
  assert.equal(probabilityFromPrerequisiteGroups(groups, {}, { 1: "unknown" }), null);
});

test("2025 repeat intention remains unresolved and rules 4/6 are old-bylaw only", () => {
  const unknown2025 = evaluateForecastPair({
    studentId: 1, courseId: 2, bylawCode: "bylaw_2025", targetTermType: "spring",
    attempts: [{ courseId: 2, attemptState: "passed" }], repeatIntention: null,
  });
  assert.equal(unknown2025.isUnresolved, true);
  assert.equal(unknown2025.unresolvedReason, "repeat_intention_unknown_2025");
  const active2025 = evaluateForecastPair({
    studentId: 1, courseId: 2, bylawCode: "bylaw_2025", targetTermType: "spring",
    targetIsNextTerm: true, attempts: [{ courseId: 2, attemptState: "active" }],
    historicalFailRate: 0.25, historyAttemptCount: 40,
  });
  assert.equal(active2025, null);
});

test("cap walk uses full credits, keeps unresolved out, and exempts graduating students", () => {
  const candidates = [
    { position: 1, courseId: 1, p: 1, credits: 12, countsTowardRegistrationCap: true },
    { position: 2, courseId: 2, p: 0.8, credits: 9, countsTowardRegistrationCap: true },
    { position: 3, courseId: 3, p: null, isUnresolved: true, credits: 3, countsTowardRegistrationCap: true },
  ];
  const capped = applyStudentCreditCap(candidates, { maximum: 19, termType: "fall" });
  assert.equal(capped[0].p, 1);
  assert.equal(capped[1].p, 0);
  assert.equal(capped[1].trimmedByCap, true);
  assert.equal(capped[2].p, null);
  const graduating = applyStudentCreditCap(candidates, {
    graduating: true, remainingGraduationCredits: 24, termType: "spring",
  });
  assert.equal(graduating[1].p, 0.8);
  const summerGrad = applyStudentCreditCap(candidates, {
    graduating: true, remainingGraduationCredits: 24, termType: "summer",
  });
  assert.equal(summerGrad[1].p, 0.8);
});


test("course aggregation uses unrounded p, component-specific sections and incomplete counts", () => {
  const result = aggregateCourseForecast([
    { p: 1 }, { p: 0.8 }, { p: 0.25 },
    { p: null, isUnresolved: true },
    { p: 1, nullCap: true }, { p: 1, capFlagUnknown: true },
  ], [
    { component_type: "lecture" },
    { component_type: "tutorial" },
    { component_type: "lab", lab_kind: "physics" },
  ]);
  assert.equal(result.predicted_headcount, 4.05);
  assert.equal(result.implied_lecture_sections, 1);
  assert.equal(result.implied_tutorial_sections, 1);
  assert.equal(result.implied_lab_sections, 1);
  assert.equal(result.unresolved_pair_count, 1);
  assert.equal(result.null_cap_student_count, 1);
  assert.equal(result.cap_flag_unknown_student_count, 1);
});

test("Table 8 offering history can rule out a target term before eligibility", () => {
  const pair = evaluateForecastPair({
    studentId: 8,
    courseId: 18,
    bylawCode: "old_cs",
    targetTermType: "spring",
    slot: { termType: "spring" },
    offeringHistory: ["fall"],
    eligibleNow: true,
  });
  assert.equal(pair.ruleNumber, 1);
  assert.equal(pair.p, 0);
});

test("a prerequisite failure is not current when a later active attempt exists", () => {
  const pair = evaluateForecastPair({
    studentId: 9,
    courseId: 20,
    bylawCode: "old_cs",
    targetTermType: "spring",
    slot: { termType: "spring" },
    attempts: [
      { course_id: 10, attempt_state: "failed", term_order: 20251 },
      { course_id: 10, attempt_state: "active", term_order: 20253 },
    ],
    prerequisites: [[{ requisite_type: "course", required_course_id: 10 }]],
    eligibleNow: false,
  });
  assert.notEqual(pair?.ruleNumber, 3);
});

test("old-bylaw unknown repeat intention uses historical repeat rate when history is thick", () => {
  const pair = evaluateForecastPair({
    studentId: 10,
    courseId: 22,
    bylawCode: "old_cs",
    targetTermType: "fall",
    attempts: [{ course_id: 22, attempt_state: "passed" }],
    repeatIntention: null,
    eligibleToRepeat: true,
    historicalRepeatRate: 0.2,
    historyAttemptCount: 30,
  });
  assert.equal(pair.ruleNumber, 2);
  assert.equal(pair.p, 0.2);
  assert.equal(pair.method, "rates");
});


test("credit-cap matching follows the locked old and 2025 bylaw bands", () => {
  const oldLimits = [
    { id: 1, term_type: "fall_spring", population: "default", min_cgpa: null, max_cgpa: 2, min_cgpa_inclusive: false, max_cgpa_inclusive: false, max_credits: 13, priority: 1 },
    { id: 2, term_type: "fall_spring", population: "past_first_year", min_cgpa: 3, max_cgpa: null, min_cgpa_inclusive: false, max_cgpa_inclusive: false, max_credits: 21, priority: 2 },
    { id: 3, term_type: "fall_spring", population: "default", min_cgpa: null, max_cgpa: null, min_cgpa_inclusive: false, max_cgpa_inclusive: false, max_credits: 19, priority: 3 },
    { id: 4, term_type: "summer", population: "graduating", max_credits: 9, priority: 4 },
    { id: 5, term_type: "summer", population: "default", max_credits: 7, priority: 5 },
  ];
  assert.equal(matchCreditLimit({ limits: oldLimits, bylawCode: "old_cs", termType: "fall", cgpa: 1.9, regularSemesters: 2, firstSemester: false, graduating: false }).maximum, 13);
  assert.equal(matchCreditLimit({ limits: oldLimits, bylawCode: "old_cs", termType: "fall", cgpa: 3.1, regularSemesters: 1, firstSemester: false, graduating: false }).maximum, 19);
  assert.equal(matchCreditLimit({ limits: oldLimits, bylawCode: "old_cs", termType: "fall", cgpa: 3.1, regularSemesters: 2, firstSemester: false, graduating: false }).maximum, 21);
  assert.equal(matchCreditLimit({ limits: oldLimits, bylawCode: "old_cs", termType: "summer", cgpa: 2.5, regularSemesters: 2, firstSemester: false, graduating: true }).maximum, 9);

  const newLimits = [
    { id: 10, term_type: "fall_spring", population: "first_semester", max_credits: 18, priority: 1 },
    { id: 11, term_type: "fall_spring", population: "default", min_cgpa: null, max_cgpa: 2, max_cgpa_inclusive: false, max_credits: 12, priority: 2 },
    { id: 12, term_type: "fall_spring", population: "default", min_cgpa: 3, max_cgpa: 3.3, min_cgpa_inclusive: true, max_cgpa_inclusive: false, max_credits: 21, priority: 6 },
    { id: 13, term_type: "fall_spring", population: "default", min_cgpa: 2, max_cgpa: 3, min_cgpa_inclusive: true, max_cgpa_inclusive: false, max_credits: 18, priority: 5 },
  ];
  assert.equal(matchCreditLimit({ limits: newLimits, bylawCode: "bylaw_2025", termType: "fall", cgpa: null, regularSemesters: 0, firstSemester: true, graduating: false }).maximum, 18);
  assert.equal(matchCreditLimit({ limits: newLimits, bylawCode: "bylaw_2025", termType: "fall", cgpa: 1.9, regularSemesters: 2, firstSemester: false, graduating: false }).maximum, 12);
  assert.equal(matchCreditLimit({ limits: newLimits, bylawCode: "bylaw_2025", termType: "fall", cgpa: 3.0, regularSemesters: 2, firstSemester: false, graduating: false }).maximum, 21);
});

test("an INC prerequisite is unresolved, not a failed prerequisite", () => {
  const requisites = [{ group_number: 1, requisite_type: "course", required_course_id: 10 }];
  assert.equal(evaluateRequisites(requisites, {
    passedCourseIds: [],
    courseAttemptStates: new Map([["10", "unresolved"]]),
  }), "unresolved");
  const pair = evaluateForecastPair({
    studentId: 11,
    courseId: 20,
    bylawCode: "old_cs",
    targetTermType: "fall",
    slot: { termType: "fall" },
    attempts: [{ course_id: 10, attempt_state: "unresolved", term_order: 20251 }],
    prerequisites: [requisites],
    eligibleNow: false,
  });
  assert.notEqual(pair?.ruleNumber, 3);
});


test("rule 5 with a behind-plan rate gives p = rate, not 1", () => {
  const base = { studentId: 1, courseId: 7, bylawCode: "old_cs", targetTermType: "fall", eligibleNow: true };
  const onSheet = evaluateForecastPair({ ...base, slot: { termType: "fall" } });
  assert.equal(onSheet.p, 1);
  const behind = evaluateForecastPair({ ...base, slot: { termType: "fall", behindRate: 0.25 } });
  assert.equal(behind.ruleNumber, 5);
  assert.equal(behind.p, 0.25);
  assert.equal(behind.reason, "behind_plan_rate");
  assert.equal(behind.method, "rates");
  assert.equal(evaluateForecastPair({ ...base, eligibleNow: false, slot: { termType: "fall", behindRate: 0.25 } }), null);
});

test("behind-plan rate = registered / owed over past terms, null under the minimum", () => {
  // Template 1: course 10 is a Year 1 fall course. Students sit in Year 2 fall (fall 2023 here) having
  // been enrolled in spring 2023 but never attempted course 10; 4 of 10 register that fall.
  const slots = [{ plan_template_id: 1, course_id: 10, term_type: "fall", study_year: 1 },
                 { plan_template_id: 1, course_id: 11, term_type: "fall", study_year: 2 }];
  const attempt = (course, year, type) => ({
    course_id: course, academic_year: year, term_type: type,
    term_order: year * 10 + { spring: 1, summer: 2, fall: 3 }[type],
  });
  const students = [];
  const attemptsByStudent = new Map();
  for (let i = 1; i <= 10; i += 1) {
    students.push({ student_id: i, plan_template_id: 1 });
    // fall 2022 and spring 2022, 2023 enrolled (two regular terms before Fall 2023 make it Year 2 after
    // spring 2023: three regular terms before -> Year 2), course 10 never attempted before.
    const rows = [attempt(99, 2022, "fall"), attempt(99, 2023, "spring"), attempt(11, 2023, "fall")];
    if (i <= 4) rows.push(attempt(10, 2023, "fall"));
    attemptsByStudent.set(String(i), rows);
  }
  const common = { students, attemptsByStudent, slots, targetTermType: "fall", cutoffOrder: 20233 };
  assert.equal(computeBehindPlanRates({ ...common, minOwed: 10 }).get("10"), 0.4);
  assert.equal(computeBehindPlanRates({ ...common, minOwed: 11 }).has("10"), false);
});

test("a behind-plan course counts in a term type other than its sheet term", () => {
  const base = { studentId: 1, courseId: 7, bylawCode: "old_cs", targetTermType: "fall", eligibleNow: true };
  // The sheet puts the course in spring; the student is behind and the target is fall.
  const offTerm = evaluateForecastPair({ ...base, slot: { termType: "spring", behindRate: 0.5 } });
  assert.equal(offTerm.ruleNumber, 5);
  assert.equal(offTerm.p, 0.5);
  // A plain slot of another term type is still no demand.
  assert.equal(evaluateForecastPair({ ...base, slot: { termType: "spring" } }), null);
});

test("behind-plan rate counts only owed pairs the student was eligible for", () => {
  // Course 10 sits in Year 1 spring. In fall 2023 (Year 2) half the students had passed its prerequisite (course 5).
  const slots = [{ plan_template_id: 1, course_id: 10, term_type: "spring", study_year: 1 }];
  const attempt = (course, year, type, state = "passed") => ({
    course_id: course, academic_year: year, term_type: type, attempt_state: state,
    term_order: year * 10 + { spring: 1, summer: 2, fall: 3 }[type],
  });
  const students = [];
  const attemptsByStudent = new Map();
  for (let i = 1; i <= 10; i += 1) {
    students.push({ student_id: i, plan_template_id: 1 });
    const rows = [attempt(99, 2022, "fall"), attempt(99, 2023, "spring")];
    if (i <= 5) rows.push(attempt(5, 2023, "spring"));
    if (i <= 4) rows.push(attempt(10, 2023, "fall", "active"));
    attemptsByStudent.set(String(i), rows);
  }
  const common = { students, attemptsByStudent, slots, targetTermType: "fall", cutoffOrder: 20233, minOwed: 5 };
  // Without a test: 4 of 10 owed pairs registered.
  assert.equal(computeBehindPlanRates(common).get("10"), 0.4);
  // With the test: only students 1-5 were eligible, so 4 of 5.
  const eligibilityFor = (student, before) => {
    const passed = new Set(before.filter((a) => a.attempt_state === "passed").map((a) => String(a.course_id)));
    return () => passed.has("5");
  };
  assert.equal(computeBehindPlanRates({ ...common, eligibilityFor }).get("10"), 0.8);
});

test("forecast range: widths from the backtest, never below zero, sections from the lecture size, none without a forecast", () => {
  assert.deepEqual(forecastRange("100.00", 60), { headcount_low: 63, headcount_high: 142, lecture_sections_low: 2, lecture_sections_high: 3 });
  // Small forecast: the low end stops at 0 seats and 0 sections.
  assert.deepEqual(forecastRange(10, 60), { headcount_low: 0, headcount_high: 52, lecture_sections_low: 0, lecture_sections_high: 1 });
  // No lecture class size: headcount range only.
  assert.equal(forecastRange(50, null).lecture_sections_low, null);
  assert.equal(forecastRange(50, null).headcount_high, 92);
  // Nothing forecast: no range, so an empty course does not look like a possible section.
  assert.deepEqual(forecastRange(0, 60), { headcount_low: null, headcount_high: null, lecture_sections_low: null, lecture_sections_high: null });
});

test("a course with no components but its own seat number is one group of that size", () => {
  assert.deepEqual(componentsForSizing([], { lecture: 270 }), [{ component_type: "lecture" }]);
  assert.deepEqual(componentsForSizing([], undefined), []);
  const stored = [{ component_type: "lecture" }, { component_type: "tutorial" }];
  assert.equal(componentsForSizing(stored, { lecture: 270 }), stored);
  const sizes = calculateClassSizes(componentsForSizing([], { lecture: 270 }), { ...FORECAST_CLASS_SIZES, lecture: 270 });
  assert.equal(sizes.lecture, 270);
  assert.equal(calculateImpliedSections(222, sizes.lecture), 1);
});

test("review reasons: a forecast far from last year's same term is flagged, small or unknown ones are not", () => {
  assert.deepEqual(forecastReviewReasons(0, 243), ["zero_forecast"]);
  assert.deepEqual(forecastReviewReasons("0.40", 25), ["zero_forecast"]);
  assert.deepEqual(forecastReviewReasons(0, 19), []); // too few last year to matter
  assert.deepEqual(forecastReviewReasons(2, 111), ["far_from_last_year"]);
  assert.deepEqual(forecastReviewReasons(230, 33), ["far_from_last_year"]);
  assert.deepEqual(forecastReviewReasons(233, 243), []);
  assert.deepEqual(forecastReviewReasons(8, 3), []); // over twice, but the gap is under 20 seats
  assert.deepEqual(forecastReviewReasons(60, 0), ["new_demand"]);
  assert.deepEqual(forecastReviewReasons(12, 0), []);
  assert.deepEqual(forecastReviewReasons(100, null), []); // last year's term has no registrations: nothing to compare
  assert.deepEqual(forecastReviewReasons(0, 0), []);
});
