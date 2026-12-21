/**
 * Pure helpers shared by the Phase 1 forecast engine.
 *
 * This module deliberately does not assign probabilities to rules 0–7. The
 * current project brief references report Table 8 for that ordered decision
 * table, but the table itself is not included in the supplied repository/docs.
 * Keeping these helpers pure makes the data and eligibility rules testable
 * without silently inventing probability rules.
 */

import { bestAttemptPerCourse } from "../utils/academic-calculations.js";

// The built-in sizes: the default argument of calculateClassSizes, and the fallback for a component
// with no class_size row. The forecast reads the class_size table; seed 019 holds the same numbers.
export const FORECAST_CLASS_SIZES = Object.freeze({
  lecture: 60,
  tutorial: 30,
  computingLab: 30,
  physicsOrCircuitsLab: 15,
});

const TERM_ORDER = Object.freeze({ spring: 1, summer: 2, fall: 3 });

export function termOrder(term) {
  if (!term || !Number.isInteger(Number(term.academic_year))) {
    throw new TypeError("A term must include an integer academic_year.");
  }
  const order = TERM_ORDER[String(term.term_type).toLowerCase()];
  if (!order) {
    throw new TypeError(`Unsupported academic term type: ${term.term_type}`);
  }
  return Number(term.academic_year) * 10 + order;
}


/**
 * Counts completed regular (fall/spring) semesters before the planned term.
 * Summer terms are intentionally excluded from the first-year threshold.
 */
export function countRegularSemestersBeforeTarget(attempts, targetTerm) {
  const targetOrder = termOrder(targetTerm);
  const regularTerms = new Set();
  for (const attempt of attempts ?? []) {
    const type = String(attempt.term_type ?? "").toLowerCase();
    if (type !== "fall" && type !== "spring") continue;
    if (attempt.academic_year == null) continue;
    const order = termOrder({ academic_year: attempt.academic_year, term_type: type });
    if (order < targetOrder) regularTerms.add(order);
  }
  return regularTerms.size;
}

// Study year of the planning term from the regular (fall/spring) semesters before it.
// Summer belongs to the year whose spring it follows.
export function planningPosition(attempts, term) {
  const regular = countRegularSemestersBeforeTarget(attempts, term);
  const studyYear =
    term.term_type === "summer"
      ? Math.max(1, Math.ceil(regular / 2))
      : Math.floor(regular / 2) + 1;
  return {
    study_year: studyYear,
    term_type: term.term_type,
    ordinal: regular + 1,
    regular,
  };
}

/**
 * Behind-plan rates. A course is "owed" when it sits on the student's sheet in an earlier study year,
 * has the target term type, and the student never attempted it. For each past term of the target's
 * type, count the owed (student, course) pairs among students enrolled in the previous regular term,
 * and how many registered. rate = registered / owed per course; null under `minOwed` pairs (thin
 * history gives no demand, as in rules 4 and 6). When `eligibilityFor(student, attemptsBefore)` is given it
 * returns a test per course id, and only pairs the student could register for (requisites met then) are
 * owed: the rate is then the take-up of eligible students, the group it is later applied to.
 */
export function computeBehindPlanRates({ students, attemptsByStudent, slots, targetTermType, cutoffOrder, minOwed = 30, eligibilityFor = null }) {
  const type = String(targetTermType).toLowerCase();
  const slotsByTemplate = new Map();
  for (const slot of slots) {
    if (slot.course_id == null) continue;
    const key = String(slot.plan_template_id);
    if (!slotsByTemplate.has(key)) slotsByTemplate.set(key, []);
    slotsByTemplate.get(key).push(slot);
  }
  const regularOrders = new Set();
  const termsOfType = new Map();
  for (const attempts of attemptsByStudent.values()) {
    for (const a of attempts) {
      const order = Number(a.term_order);
      if (order > cutoffOrder) continue;
      const t = String(a.term_type).toLowerCase();
      if (t === "fall" || t === "spring") regularOrders.add(order);
      if (t === type) termsOfType.set(order, { academic_year: a.academic_year, term_type: t });
    }
  }
  const tally = new Map();
  for (const student of students) {
    const templateSlots = slotsByTemplate.get(String(student.plan_template_id));
    if (!templateSlots) continue;
    const attempts = attemptsByStudent.get(String(student.student_id)) ?? [];
    for (const [order, term] of termsOfType) {
      const previousRegular = Math.max(0, ...[...regularOrders].filter((o) => o < order));
      if (!previousRegular) continue;
      const before = attempts.filter((a) => Number(a.term_order) < order);
      if (!before.some((a) => Number(a.term_order) === previousRegular)) continue;
      const { study_year: studyYear } = planningPosition(before, term);
      const attempted = new Set(before.map((a) => String(a.course_id)));
      const eligible = eligibilityFor ? eligibilityFor(student, before) : null;
      const inTerm = new Set(attempts.filter((a) => Number(a.term_order) === order).map((a) => String(a.course_id)));
      const seen = new Set();
      for (const slot of templateSlots) {
        const id = String(slot.course_id);
        if (Number(slot.study_year) >= studyYear || attempted.has(id) || seen.has(id)) continue;
        if (eligible && !eligible(id)) continue;
        seen.add(id);
        const row = tally.get(id) ?? { owed: 0, registered: 0 };
        row.owed += 1;
        if (inTerm.has(id)) row.registered += 1;
        tally.set(id, row);
      }
    }
  }
  const rates = new Map();
  for (const [id, { owed, registered }] of tally) {
    if (owed >= minOwed && registered > 0) rates.set(id, registered / owed);
  }
  return rates;
}

export function isWithinFirstYear(attempts, targetTerm) {
  return countRegularSemestersBeforeTarget(attempts, targetTerm) < 2;
}

export function assertCutoffPrecedesTarget(cutoff, target) {
  if (termOrder(cutoff) >= termOrder(target)) {
    const error = new Error(
      "informationCutoffTermId must refer to a term before targetTermId.",
    );
    error.code = "FORECAST_CUTOFF_NOT_BEFORE_TARGET";
    throw error;
  }
}

/**
 * Letter mapping used while the registration extract has no numeric marks.
 * Blank grades are active only in the latest term; older blanks are unresolved.
 */
export function deriveAttemptState(letter, isLatestTerm = false) {
  const normalized = typeof letter === "string" ? letter.trim().toUpperCase() : "";
  if (/^(A\+?|A-|B\+?|B-|C\+?|C-|D\+?|D)$/.test(normalized)) return "passed";
  if (normalized === "P" || normalized === "TR") return "passed";
  if (normalized === "F") return "failed";
  // WP is withdrawn, not passed (doctor, 2026-12-07).
  if (["W", "WP", "WF"].includes(normalized)) return "withdrawn";
  if (normalized === "I" || normalized === "INC") return "unresolved";
  return isLatestTerm ? "active" : "unresolved";
}

/**
 * Counts passed credits once per canonical course. A caller may supply a
 * canonicalCourseId function to collapse same-course code pairs confirmed by
 * the team's seed decisions; without one, database course ids are used as-is.
 */
export function calculatePassedCredits(attempts, canonicalCourseId = (id) => id) {
  const passed = new Map();
  for (const attempt of attempts) {
    if (attempt.attempt_state !== "passed") continue;
    if (attempt.counts_toward_degree === false) continue;
    const courseKey = canonicalCourseId(attempt.course_id, attempt.course_code);
    if (courseKey == null) continue;
    const credits = Number(attempt.credits);
    if (!Number.isFinite(credits)) continue;
    // Keep one credit value per course even if it was passed more than once.
    if (!passed.has(courseKey)) passed.set(courseKey, credits);
  }
  return [...passed.values()].reduce((total, credits) => total + credits, 0);
}

/**
 * Reuse the same highest-grade-per-course selection as the student transcript.
 * The input rows must include grade_points (from grade_scale_entry).
 */
export function calculateCgpa(attempts) {
  const bestAttempts = bestAttemptPerCourse(attempts);
  let weightedPoints = 0;
  let countedCredits = 0;
  for (const attempt of bestAttempts) {
    if (attempt.counts_in_gpa !== true || attempt.grade_points == null) continue;
    const credits = Number(attempt.credits);
    const points = Number(attempt.grade_points);
    if (!Number.isFinite(credits) || !Number.isFinite(points) || credits <= 0) continue;
    weightedPoints += points * credits;
    countedCredits += credits;
  }
  return countedCredits ? Number((weightedPoints / countedCredits).toFixed(2)) : null;
}

function evaluateOneRequisite(requisite, context) {
  switch (requisite.requisite_type) {
    case "course": {
      if (requisite.required_course_id == null) return undefined;
      const id = String(requisite.required_course_id);
      if (context.passedCourseIds.has(id)) return true;
      const attemptStates = context.courseAttemptStates;
      const state = attemptStates instanceof Map ? attemptStates.get(id) : attemptStates?.[id];
      if (state === "unresolved") return undefined;
      return false;
    }
    case "credits": {
      const minimum = requisite.min_credits_passed;
      if (minimum == null || context.passedCredits == null) return undefined;
      return Number(context.passedCredits) >= Number(minimum);
    }
    case "standing": {
      const minimum = requisite.min_credits_passed;
      if (minimum == null || context.passedCredits == null) return undefined;
      if (Number(context.passedCredits) < Number(minimum)) return false;
      if (
        requisite.max_credits_passed != null &&
        Number(context.passedCredits) > Number(requisite.max_credits_passed)
      ) return false;
      return true;
    }
    case "placement": {
      const result = context.placementEligibility?.(requisite, context.student);
      return typeof result === "boolean" ? result : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Evaluate prerequisite groups: AND within a group, OR across groups.
 * Returns satisfied, not_satisfied, or unresolved (unknown facts/types).
 */
export function evaluateRequisites(requisites, context) {
  if (!Array.isArray(requisites) || requisites.length === 0) return "satisfied";
  const passedCourseIds = new Set(
    [...(context.passedCourseIds ?? [])].map((id) => String(id)),
  );
  const normalizedContext = { ...context, passedCourseIds };
  const groups = new Map();
  for (const requisite of requisites) {
    const key = requisite.group_number;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(evaluateOneRequisite(requisite, normalizedContext));
  }

  let hasUnresolvedGroup = false;
  for (const results of groups.values()) {
    if (results.every((result) => result === true)) return "satisfied";
    if (results.some((result) => result === undefined) && !results.includes(false)) {
      hasUnresolvedGroup = true;
    }
  }
  return hasUnresolvedGroup ? "unresolved" : "not_satisfied";
}

/** Returns the configured size for each component present on a course. `config` has the keys of FORECAST_CLASS_SIZES. */
export function calculateClassSizes(components, config = FORECAST_CLASS_SIZES) {
  const sizes = { lecture: null, tutorial: null, lab: null };
  for (const component of components ?? []) {
    if (component.component_type === "lecture") {
      sizes.lecture = config.lecture;
    } else if (component.component_type === "tutorial") {
      sizes.tutorial = config.tutorial;
    } else if (component.component_type === "lab") {
      if (component.lab_kind === "computing") {
        sizes.lab = config.computingLab;
      } else if (["physics", "circuits", "physics_circuits"].includes(component.lab_kind)) {
        sizes.lab = config.physicsOrCircuitsLab;
      }
    }
  }
  return sizes;
}

// A course with no stored component but its own seat number (senior project, internship: class_size override for
// 'lecture') is one group of that size; otherwise the stored components decide.
export function componentsForSizing(stored, override) {
  return stored.length || override?.lecture == null ? stored : [{ component_type: "lecture" }];
}

/** Null remains null: a missing component/configuration is not zero sections. */
export function calculateImpliedSections(headcount, classSize) {
  if (classSize == null) return null;
  const count = Number(headcount);
  const size = Number(classSize);
  if (!Number.isFinite(count) || count < 0) {
    throw new TypeError("headcount must be a finite non-negative number.");
  }
  if (!Number.isFinite(size) || size <= 0) {
    throw new TypeError("classSize must be a positive finite number or null.");
  }
  return Math.ceil(count / size);
}

/** Evaluate ordered Table 8 rules for one student/course pair. */
export function evaluateForecastPair(input) {
  const {
    studentId, courseId, bylawCode, targetTermType, targetIsNextTerm = false,
    slot = null, offeringHistory = [], attempts = [], eligibleNow = false,
    prerequisites = [], historicalPassRate = null, historicalFailRate = null,
    historicalRepeatRate = null, historyAttemptCount = 0, repeatIntention = null,
  } = input;
  const oldBylaw = bylawCode === "old_cs";
  const result = (ruleNumber, p, extra = {}) => ({ studentId, courseId, ruleNumber, p,
    isUnresolved: false, unresolvedReason: null,
    method: "simple_count", ...extra });
  const unresolved = (reason) => ({ studentId, courseId, ruleNumber: null, p: null,
    isUnresolved: true, unresolvedReason: reason, method: "simple_count" });

  // Rule 0: an elective pool course has no demand until chosen.
  if (slot?.electivePoolId != null && slot?.chosen !== true) return null;

  // Rule 1: only a known offering pattern can rule a course out.
  const types = new Set((offeringHistory ?? []).map((x) => typeof x === "string"
    ? x.toLowerCase() : String(x.termType ?? x.term_type).toLowerCase()));
  const target = String(targetTermType ?? "").toLowerCase();
  const summerEveryYear = target === "summer" && types.has("summer") &&
    input.allSummerTermsCount != null && Number(input.summerTermsWithHistory) >= Number(input.allSummerTermsCount);
  if (types.size > 0 && !types.has(target) && !summerEveryYear) {
    return result(1, 0, { reason: "not_offered_in_target_term" });
  }

  const history = attempts ?? [];
  const sameCourse = history.filter((a) => String(a.courseId ?? a.course_id) === String(courseId));
  const passed = sameCourse.some((a) => (a.attemptState ?? a.attempt_state) === "passed");
  const latestByCourse = new Map();
  for (const attempt of [...history].sort((a, b) => Number(a.term_order ?? 0) - Number(b.term_order ?? 0))) {
    latestByCourse.set(String(attempt.courseId ?? attempt.course_id), attempt);
  }
  const active = (latestByCourse.get(String(courseId))?.attemptState ?? latestByCourse.get(String(courseId))?.attempt_state) === "active";

  // Rule 2: a course already passed.
  if (passed) {
    if (repeatIntention === false || input.eligibleToRepeat === false) return result(2, 0, { reason: "passed_no_repeat_demand" });
    if (repeatIntention === true && input.eligibleToRepeat === true) return result(2, 1, { reason: "known_repeat_intention" });
    if (repeatIntention == null) {
      if (!oldBylaw) return unresolved("repeat_intention_unknown_2025");
      if (Number(historyAttemptCount) < 30 || historicalRepeatRate == null) {
        return result(2, 0, { reason: "repeat_history_thin", method: "simple_count" });
      }
      return result(2, clampProbability(historicalRepeatRate), { reason: "historical_repeat_rate", method: "rates" });
    }
  }

  // Rule 3: known failed prerequisite; W/INC do not enter this set.
  const failedIds = new Set([...latestByCourse.entries()]
    .filter(([, attempt]) => (attempt.attemptState ?? attempt.attempt_state) === "failed")
    .map(([id]) => id));
  const requiredIds = (prerequisites ?? []).flatMap((g) => Array.isArray(g) ? g : (g.requisites ?? [g]))
    .filter((r) => (r.requisite_type ?? r.requisiteType) === "course")
    .map((r) => String(r.required_course_id ?? r.requiredCourseId));
  if (requiredIds.some((id) => failedIds.has(id))) return result(3, 0, { reason: "failed_required_prerequisite" });

  // Rule 4: active now and forecast is the next term, old bylaw only.
  if (oldBylaw && targetIsNextTerm && active) {
    if (Number(historyAttemptCount) >= 30 && historicalFailRate != null) {
      return result(4, clampProbability(historicalFailRate), { method: "rates", reason: "active_course_retake_demand" });
    }
    return result(4, 0, { method: "simple_count", reason: "active_course_thin_history" });
  }

  // Rule 5: eligible now and included on this term's official sheet.
  if (eligibleNow && slot && (slot.behindRate != null || String(slot.termType ?? slot.term_type).toLowerCase() === target)) {
    // A behind-plan slot (an earlier-year course the student never attempted) carries the past rate
    // at which such students registered; every other sheet slot is p = 1.
    if (slot.behindRate != null) {
      return result(5, clampProbability(slot.behindRate), { reason: "behind_plan_rate", method: "rates" });
    }
    return result(5, 1, { reason: "eligible_official_sheet_slot" });
  }

  // Rule 6: only old bylaw; rates belong to the in-progress prerequisite courses.
  if (oldBylaw && input.availableIfInProgressPass === true) {
    const passRates = input.prerequisitePassRates ?? historicalPassRate;
    const counts = input.prerequisiteAttemptCounts ?? {};
    const states = input.prerequisiteStates ?? {};
    const thin = Object.entries(states).some(([id, state]) => state === "in_progress" &&
      ((counts[id] != null && Number(counts[id]) < 30) ||
       (counts[id] == null && typeof passRates === "object" && passRates?.[id] == null)));
    if (thin) return result(6, 0, { method: "simple_count", reason: "prerequisite_history_thin" });
    const p = probabilityFromPrerequisiteGroups(prerequisites, passRates, states);
    if (p == null) return unresolved("prerequisite_probability_unresolved");
    return result(6, p, { method: "rates", reason: "in_progress_prerequisite_probability" });
  }

  // Rule 7: excluded from baseline, therefore no stored row.
  return null;
}

function clampProbability(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new TypeError("Probability/rate must be finite.");
  return Math.max(0, Math.min(1, n));
}

/** AND within each group, OR across groups. */
export function probabilityFromPrerequisiteGroups(groups, passRates, states = {}) {
  if (!Array.isArray(groups) || groups.length === 0) return 1;
  const groupPs = [];
  for (const raw of groups) {
    const reqs = Array.isArray(raw) ? raw : (raw.requisites ?? [raw]);
    const ps = [];
    for (const req of reqs) {
      if ((req.requisite_type ?? req.requisiteType) !== "course") continue;
      const id = String(req.required_course_id ?? req.requiredCourseId);
      const state = states[id] ?? "unknown";
      if (state === "passed") ps.push(1);
      else if (state === "failed") ps.push(0);
      else if (state === "in_progress") {
        const rate = typeof passRates === "number" ? passRates : passRates?.[id];
        if (rate == null || !Number.isFinite(Number(rate))) return null;
        ps.push(clampProbability(rate));
      } else return null;
    }
    // A group containing only non-course prerequisites is already satisfied by
    // the caller's eligibility check; it contributes probability 1.
    groupPs.push(ps.length ? ps.reduce((a, b) => a * b, 1) : 1);
  }
  return clampProbability(1 - groupPs.reduce((remaining, p) => remaining * (1 - p), 1));
}

/** Apply the cap in official-sheet order using full credits, never p * credits. */
export function applyStudentCreditCap(candidates, options = {}) {
  const graduating = options.graduating === true;
  const remaining = options.remainingGraduationCredits == null ? null : Math.max(0, Number(options.remainingGraduationCredits));
  const maximum = graduating ? (String(options.termType).toLowerCase() === "summer" ? 9 : remaining)
    : (options.maximum == null ? null : Number(options.maximum));
  let used = 0;
  const result = [];
  for (const candidate of [...(candidates ?? [])].sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))) {
    const row = { ...candidate, trimmedByCap: false };
    if (row.isUnresolved || row.p == null || Number(row.p) <= 0) { result.push(row); continue; }
    if (maximum == null) row.nullCap = true;
    if (row.countsTowardRegistrationCap == null) { row.capFlagUnknown = true; result.push(row); continue; }
    if (row.countsTowardRegistrationCap === false) { result.push(row); continue; }
    const credits = Number(row.credits ?? 0);
    if (!Number.isFinite(credits) || credits < 0) throw new TypeError("Candidate credits must be non-negative.");
    if (maximum == null) { result.push(row); continue; }
    if (used + credits > maximum) { row.p = 0; row.trimmedByCap = true; }
    else used += credits;
    result.push(row);
  }
  return result;
}

/** Aggregate already cap-processed student lines into one course output row. */
export function aggregateCourseForecast(lines, components = [], options = {}) {
  const unresolved = (lines ?? []).filter((line) => line.isUnresolved || line.p == null);
  const counted = (lines ?? []).filter((line) => !line.isUnresolved && line.p != null && Number(line.p) > 0);
  const headcount = counted.reduce((sum, line) => sum + Number(line.p), 0);
  const sizes = calculateClassSizes(components, options.classSizes);
  const countFlag = (key) => counted.filter((line) => line[key] === true).length;
  return {
    predicted_headcount: Number(headcount.toFixed(2)),
    method: options.method ?? "simple_count",
    lecture_class_size: sizes.lecture,
    tutorial_class_size: sizes.tutorial,
    lab_class_size: sizes.lab,
    implied_lecture_sections: calculateImpliedSections(headcount, sizes.lecture),
    implied_tutorial_sections: calculateImpliedSections(headcount, sizes.tutorial),
    implied_lab_sections: calculateImpliedSections(headcount, sizes.lab),
    unresolved_pair_count: unresolved.length,
    null_cap_student_count: countFlag("nullCap"),
    first_year_undefined_student_count: countFlag("firstYearUndefined"),
    cap_flag_unknown_student_count: countFlag("capFlagUnknown"),
  };
}


const toNumberOrNull = (value) => (value == null ? null : Number(value));

export function matchCreditLimit({ limits, bylawCode, termType, cgpa, regularSemesters, firstSemester, graduating }) {
  const season = String(termType ?? "").trim().toLowerCase() === "summer" ? "summer" : "fall_spring";
  const rows = limits.filter((row) => row.term_type === season).sort((a, b) => Number(a.priority) - Number(b.priority));
  if (graduating) {
    const row = rows.find((item) => item.population === "graduating");
    if (row) return { row, maximum: season === "summer" ? 9 : null, graduating: true };
    if (bylawCode === "old_cs" && season === "fall_spring") {
      return { row: null, maximum: null, graduating: true };
    }
  }
  if (bylawCode === "old_cs") {
    if (season === "summer") {
      const row = rows.find((item) => item.population === "default" && item.max_credits != null);
      return { row: row ?? null, maximum: toNumberOrNull(row?.max_credits), graduating: false };
    }
    if (cgpa != null && cgpa < 2.0) {
      const row = rows.find((item) => item.population === "default" && item.max_cgpa != null && Number(item.max_cgpa) <= 2.0);
      if (row) return { row, maximum: toNumberOrNull(row.max_credits), graduating: false };
    }
    if (cgpa != null && cgpa > 3.0 && regularSemesters >= 2) {
      const row = rows.find((item) => item.population === "past_first_year");
      if (row) return { row, maximum: toNumberOrNull(row.max_credits), graduating: false };
    }
    const row = rows.find((item) => item.population === "default" && item.max_credits != null && (item.min_cgpa == null && item.max_cgpa == null || (cgpa != null && cgpa >= Number(item.min_cgpa ?? -Infinity) && cgpa < Number(item.max_cgpa ?? Infinity))));
    return { row: row ?? null, maximum: toNumberOrNull(row?.max_credits), graduating: false };
  }

  if (season === "summer") {
    const row = rows.find((item) => item.population === "default" && item.max_credits != null);
    return { row: row ?? null, maximum: toNumberOrNull(row?.max_credits), graduating: false };
  }
  if (firstSemester) {
    const row = rows.find((item) => item.population === "first_semester");
    if (row) return { row, maximum: toNumberOrNull(row.max_credits), graduating: false };
  }
  if (cgpa == null) return { row: null, maximum: null, graduating: false };
  const row = rows.find((item) => {
    if (item.population !== "default" || item.max_credits == null) return false;
    const min = item.min_cgpa == null ? null : Number(item.min_cgpa);
    const max = item.max_cgpa == null ? null : Number(item.max_cgpa);
    const meetsMin = min == null || (item.min_cgpa_inclusive ? cgpa >= min : cgpa > min);
    const meetsMax = max == null || (item.max_cgpa_inclusive ? cgpa <= max : cgpa < max);
    return meetsMin && meetsMax;
  });
  return { row: row ?? null, maximum: toNumberOrNull(row?.max_credits), graduating: false };
}


// Range around a forecast headcount (2026-12-20). Seats registered minus seats forecast, over the five replayed terms
// (Fall 2024 to Fall 2026, every course with a forecast or registrations): 10th percentile -37, 90th percentile +42.
// Leave one term out, the band covered 61-88% of headcounts (77% on average) and 76-93% of lecture-section counts (89%).
// It is a width from past errors, not a promise. Re-measure with `npm run forecast:backtest` after an engine change.
export const FORECAST_RANGE = Object.freeze({ low: -37, high: 42 });

/**
 * headcount_low/high and lecture_sections_low/high for one course row; null when nothing is forecast. A row of a
 * prediction run carries its own range (10th/90th percentile, stored); older rows get the fixed width above.
 */
export function forecastRange(predictedHeadcount, lectureClassSize, stored = null) {
  const forecast = Number(predictedHeadcount);
  const hasStored = stored?.low != null && stored?.high != null;
  if (!hasStored && !(forecast >= 1)) {
    return { headcount_low: null, headcount_high: null, lecture_sections_low: null, lecture_sections_high: null };
  }
  const low = hasStored ? Number(stored.low) : Math.max(0, forecast + FORECAST_RANGE.low);
  const high = hasStored ? Number(stored.high) : forecast + FORECAST_RANGE.high;
  const size = Number(lectureClassSize) > 0 ? Number(lectureClassSize) : null;
  return {
    headcount_low: Number(low.toFixed(2)),
    headcount_high: Number(high.toFixed(2)),
    lecture_sections_low: size ? Math.ceil(low / size) : null,
    lecture_sections_high: size ? Math.ceil(high / size) : null,
  };
}

/**
 * Why a course's forecast looks wrong, so the coordinator checks it before deciding (Omar, 2026-12-21; the thresholds are
 * a proposal, not a bylaw rule). It compares the forecast with the CS registrations of the same term one year earlier:
 *  - zero_forecast: the forecast is under 1 seat but at least REVIEW.minSeats registered last year;
 *  - far_from_last_year: the forecast is under half or over twice last year's seats and the gap is at least minSeats;
 *  - new_demand: nobody registered last year (the data has that term) but the forecast is at least minSeats.
 * `previousRegistered` is null when the data has no registrations for last year's term: nothing is compared then.
 */
export const REVIEW = { minSeats: 20, lowRatio: 0.5, highRatio: 2 };
export function forecastReviewReasons(forecast, previousRegistered) {
  if (previousRegistered == null) return [];
  const seats = Math.round(Number(forecast));
  const gap = Math.abs(seats - previousRegistered);
  if (seats < 1) return previousRegistered >= REVIEW.minSeats ? ["zero_forecast"] : [];
  if (previousRegistered === 0) return seats >= REVIEW.minSeats ? ["new_demand"] : [];
  const ratio = seats / previousRegistered;
  return gap >= REVIEW.minSeats && (ratio < REVIEW.lowRatio || ratio > REVIEW.highRatio) ? ["far_from_last_year"] : [];
}

/**
 * Section sizing of a stored course row: the level its sections were sized on (mean, p70 or p80; null on rows without a
 * prediction, which size on the headcount), the number used, and the sections every level would give per component.
 * Prediction rows stored before 2026-12-21 have no level and no P70: they were sized on P80, and P70 is null for them.
 */
export function forecastSizing(row) {
  const level = row.sizing_level ?? (row.headcount_p80 != null ? "p80" : null);
  if (level == null) return { sizing_level: null, sized_on: null, sections_by_level: null };
  const values = { mean: row.predicted_headcount, p70: row.headcount_p70, p80: row.headcount_p80 };
  const sections = (value, size) => (value == null || size == null ? null : calculateImpliedSections(Number(value), size));
  const sectionsByLevel = {};
  for (const key of ["mean", "p70", "p80"]) {
    sectionsByLevel[key] = values[key] == null ? null : {
      headcount: Number(values[key]),
      lecture: sections(values[key], row.lecture_class_size),
      tutorial: sections(values[key], row.tutorial_class_size),
      lab: sections(values[key], row.lab_class_size),
    };
  }
  return { sizing_level: level, sized_on: values[level] == null ? null : Number(values[level]), sections_by_level: sectionsByLevel };
}
