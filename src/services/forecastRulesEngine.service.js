import { notify, termLabel, userIdsWithRole } from "./notification.service.js";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { transaction } from "../utils/transaction.js";
import { intakeDemand, loadAdherence, validateIntake } from "./forecastIntake.service.js";
import { AppError } from "../utils/AppError.js";
import { findRun } from "./forecastRunReads.service.js";
import { learnedDemand, loadModelData } from "./forecastModel.service.js";
import { predictForRun } from "./forecastPredict.service.js";
import { logger } from "../utils/logger.js";
import {
  FORECAST_CLASS_SIZES,
  calculateImpliedSections,
  aggregateCourseForecast,
  applyStudentCreditCap,
  assertCutoffPrecedesTarget,
  calculateCgpa,
  calculatePassedCredits,
  componentsForSizing,
  computeBehindPlanRates,
  countRegularSemestersBeforeTarget,
  planningPosition,
  evaluateForecastPair,
  evaluateRequisites,
  matchCreditLimit,
} from "./forecastRulesEngine.utils.js";

const queryCache = new Map();

async function sql(name) {
  if (!queryCache.has(name)) {
    queryCache.set(
      name,
      readFile(fileURLToPath(new URL(`../../db/queries/${name}`, import.meta.url)), "utf8"),
    );
  }
  return queryCache.get(name);
}

async function runQuery(client, name, params = []) {
  return client.query(await sql(name), params);
}

const asId = (value) => String(value);
const numeric = (value) => (value == null ? null : Number(value));
const normalized = (value) => String(value ?? "").trim().toLowerCase();

function groupBy(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

function groupRequisites(rows) {
  const byCourse = new Map();
  for (const row of rows) {
    const key = asId(row.course_id);
    if (!byCourse.has(key)) byCourse.set(key, new Map());
    const groups = byCourse.get(key);
    if (!groups.has(Number(row.group_number))) groups.set(Number(row.group_number), []);
    groups.get(Number(row.group_number)).push(row);
  }
  return new Map(
    [...byCourse].map(([courseId, groups]) => [courseId, [...groups.values()]]),
  );
}

function addGradePoints(attempts, gradeScalesByBylaw, courseById) {
  return attempts.map((attempt) => {
    const course = courseById.get(asId(attempt.course_id));
    const entries = gradeScalesByBylaw.get(asId(course?.bylaw_id)) ?? [];
    const grade = entries.find((entry) => normalized(entry.letter) === normalized(attempt.letter));
    return { ...attempt, grade_points: grade?.grade_points == null ? null : Number(grade.grade_points) };
  });
}

function statsForHistory(rows) {
  const byCourse = groupBy(rows, (row) => asId(row.course_id));
  const result = new Map();
  for (const [courseId, courseRows] of byCourse) {
    // W and INC/unresolved rows are attempts in the denominator, not failures.
    const rateRows = courseRows.filter((row) => ["passed", "failed", "withdrawn", "unresolved"].includes(row.attempt_state));
    const attemptCount = rateRows.length;
    const passCount = rateRows.filter((row) => row.attempt_state === "passed").length;
    const failCount = rateRows.filter((row) => row.attempt_state === "failed").length;
    const studentCourses = groupBy(courseRows, (row) => asId(row.student_id));
    let passedPairs = 0;
    let repeatedAfterPassPairs = 0;
    for (const attempts of studentCourses.values()) {
      const ordered = [...attempts].sort((a, b) => Number(a.term_order) - Number(b.term_order));
      let passedBefore = false;
      let hasPassed = false;
      let repeatedAfterPass = false;
      for (const attempt of ordered) {
        if (passedBefore) repeatedAfterPass = true;
        if (attempt.attempt_state === "passed") {
          hasPassed = true;
          passedBefore = true;
        }
      }
      if (hasPassed) passedPairs += 1;
      if (hasPassed && repeatedAfterPass) repeatedAfterPassPairs += 1;
    }
    result.set(courseId, {
      attemptCount,
      passCount,
      failCount,
      passRate: attemptCount >= 30 ? passCount / attemptCount : null,
      failRate: attemptCount >= 30 ? failCount / attemptCount : null,
      repeatRate: attemptCount >= 30 && passedPairs > 0 ? repeatedAfterPassPairs / passedPairs : null,
    });
  }
  return result;
}

// A term type counts as "offered" only with real seats: at least 5 and 5% of the course's seats.
// A few stray registrations (late add, data noise) must not make a Fall course a Spring course.
function historyOfferingMap(rows) {
  const total = new Map();
  for (const row of rows) total.set(asId(row.course_id), (total.get(asId(row.course_id)) ?? 0) + Number(row.seat_count ?? Infinity));
  const map = new Map();
  for (const row of rows) {
    const key = asId(row.course_id);
    const seats = Number(row.seat_count ?? Infinity);
    if (seats < 5 || seats < 0.05 * total.get(key)) continue;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(normalized(row.term_type));
  }
  return map;
}

function lastAttemptByCourse(attempts) {
  const map = new Map();
  for (const attempt of [...attempts].sort((a, b) => Number(a.term_order) - Number(b.term_order))) {
    map.set(asId(attempt.course_id), attempt);
  }
  return map;
}

function prerequisiteStateMap(prerequisites, lastByCourse, passedCourseIds) {
  const states = {};
  for (const group of prerequisites ?? []) {
    for (const requisite of group) {
      if (requisite.requisite_type !== "course" || requisite.required_course_id == null) continue;
      const id = asId(requisite.required_course_id);
      if (passedCourseIds.has(id)) states[id] = "passed";
      else {
        const last = lastByCourse.get(id);
        if (!last) states[id] = "not_attempted";
        else if (last.attempt_state === "active") states[id] = "in_progress";
        else if (last.attempt_state === "failed") states[id] = "failed";
        else states[id] = "unresolved";
      }
    }
  }
  return states;
}

function makeUnresolved(studentId, courseId, reason) {
  return {
    studentId,
    courseId,
    ruleNumber: null,
    p: null,
    isUnresolved: true,
    unresolvedReason: reason,
    method: "simple_count",
    trimmedByCap: false,
  };
}

async function loadForecastData(client, targetTermId, cutoffTermId) {
  const termsResult = await runQuery(client, "academic_terms_by_id.sql", [[targetTermId, cutoffTermId]]);
  const termsById = new Map(termsResult.rows.map((term) => [asId(term.id), term]));
  const target = termsById.get(asId(targetTermId));
  const cutoff = termsById.get(asId(cutoffTermId));
  if (!target) throw new AppError(400, "UNKNOWN_TARGET_TERM", "targetTermId does not identify an existing academic term.");
  if (!cutoff) throw new AppError(400, "UNKNOWN_CUTOFF_TERM", "informationCutoffTermId does not identify an existing academic term.");
  try { assertCutoffPrecedesTarget(cutoff, target); }
  catch { throw new AppError(400, "FORECAST_CUTOFF_NOT_BEFORE_TARGET", "informationCutoffTermId must refer to a term before targetTermId."); }

  // One query at a time: a transaction client cannot run queries in parallel.
  const studentsResult = await runQuery(client, "forecast_students.sql");
  const attemptsResult = await runQuery(client, "student_attempts_before_cutoff.sql", [cutoffTermId]);
  const offeringHistoryResult = await runQuery(client, "course_offering_history.sql", [cutoffTermId]);
  const students = studentsResult.rows;
  const cutoffOrder = Number(cutoff.term_order);
  const previousTermResult = await client.query(
    `SELECT max(academic_year * 10 + CASE term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) AS term_order
       FROM academic_term
      WHERE (academic_year * 10 + CASE term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) < $1`,
    [Number(target.term_order)],
  );
  const targetPreviousOrder = numeric(previousTermResult.rows[0]?.term_order);
  // Student standing, eligibility, and active-course state may read through the cutoff term.
  // Historical rate calculations below are deliberately strict-before-cutoff.
  // Courses still in progress (blank grade) in terms between the cutoff and the target are assumed passed,
  // so a student mid-prerequisite counts as having it. shortcut: pass assumed for all, no per-course pass
  // rate; upgrade if the backtest shows it overshoots.
  const pendingResult = await client.query(
    `SELECT e.student_id, e.course_id, e.academic_term_id, t.academic_year, t.term_type,
            (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) AS term_order,
            'passed' AS attempt_state, NULL::numeric AS percentage, NULL::numeric AS final_exam_percentage,
            NULL::varchar AS letter, c.credits, c.counts_in_gpa, c.counts_toward_degree, c.counts_toward_registration_cap
       FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id JOIN course c ON c.id = e.course_id
      WHERE e.attempt_state = 'active'
        AND (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) > $1
        AND (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) < $2
      ORDER BY e.student_id, term_order, e.course_id`,
    [cutoffOrder, Number(target.term_order)],
  );
  // Same for blank-grade courses inside the cutoff term (cutoff chosen as the term still in progress).
  const targetOrder = Number(target.term_order);
  const inProgressAsPassed = attemptsResult.rows.map((row) =>
    row.attempt_state === "active" && Number(row.term_order) < targetOrder ? { ...row, attempt_state: "passed" } : row);
  const attempts = [...inProgressAsPassed, ...pendingResult.rows];
  const templateBylaws = await client.query(
    `SELECT DISTINCT pt.bylaw_id
       FROM plan_template pt JOIN program p ON p.id=pt.program_id
      WHERE p.code='CS'`,
  );
  const bylawIds = [...new Set([
    ...students.map((student) => asId(student.bylaw_id)),
    ...templateBylaws.rows.map((row) => asId(row.bylaw_id)),
  ])];
  const perBylaw = new Map();
  for (const bylawId of bylawIds) {
    const slots = await runQuery(client, "template_slots_ordered.sql", [bylawId]);
    const requisites = await runQuery(client, "course_requisites_grouped.sql", [bylawId]);
    const limits = await runQuery(client, "credit_limits_for_bylaw.sql", [bylawId]);
    const components = await runQuery(client, "course_components.sql", [bylawId]);
    const grades = await runQuery(client, "grade_scale_for_bylaw.sql", [bylawId]);
    const electivePools = await runQuery(client, "elective_pool_members.sql", [bylawId]);
    const historicalRows = await client.query(
        `SELECT e.student_id, e.course_id, e.attempt_state, t.term_type,
                (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) AS term_order
           FROM enrollment e JOIN academic_term t ON t.id=e.academic_term_id
           JOIN course c ON c.id=e.course_id
          WHERE c.bylaw_id=$1 AND (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) < $2
          ORDER BY e.student_id, e.course_id, term_order`, [bylawId, cutoffOrder]);
    const summerTerms = await client.query(
        `SELECT count(*)::int AS count FROM academic_term t
          WHERE t.term_type='summer' AND (t.academic_year * 10 + 2) <= $1`, [cutoffOrder]);
    perBylaw.set(bylawId, {
      slots: slots.rows,
      requisites: groupRequisites(requisites.rows),
      limits: limits.rows,
      components: groupBy(components.rows, (row) => asId(row.course_id)),
      grades: grades.rows,
      electivePools: groupBy(electivePools.rows, (row) => asId(row.elective_pool_id)),
      historicalRows: historicalRows.rows,
      offeringRows: offeringHistoryResult.rows,
      summerTermsCount: Number(summerTerms.rows[0]?.count ?? 0),
    });
  }
  const allCourseRows = await client.query(
    `SELECT c.id, c.bylaw_id, c.code, c.title, c.credits, c.counts_toward_registration_cap,
            c.counts_toward_degree, c.counts_in_gpa
       FROM course c WHERE c.bylaw_id = ANY($1::bigint[])`, [bylawIds]);
  const courseById = new Map(allCourseRows.rows.map((row) => [asId(row.id), row]));
  const gradeScalesByBylaw = new Map([...perBylaw].map(([id, data]) => [id, data.grades]));
  const enrichedAttempts = addGradePoints(attempts, gradeScalesByBylaw, courseById);
  const attemptsByStudent = groupBy(enrichedAttempts, (row) => asId(row.student_id));
  const historicalByBylaw = new Map();
  for (const [bylawId, data] of perBylaw) {
    historicalByBylaw.set(bylawId, {
      stats: statsForHistory(data.historicalRows),
      offerings: historyOfferingMap(data.offeringRows),
    });
  }
  const behindRates = computeBehindPlanRates({
    students,
    attemptsByStudent,
    slots: [...perBylaw.values()].flatMap((data) => data.slots),
    targetTermType: target.term_type,
    cutoffOrder,
    eligibilityFor: (student, before) => eligibilityOf(perBylaw, student, before),
  });
  return { target, cutoff, students, attemptsByStudent, perBylaw, historicalByBylaw, courseById, targetPreviousOrder, behindRates };
}

// Requisite test for a student with the given attempts: returns (courseId) => requisites met.
function eligibilityOf(perBylaw, student, before) {
  const bylawData = perBylaw.get(asId(student.bylaw_id));
  const latest = lastAttemptByCourse(before);
  const context = {
    passedCourseIds: new Set(before.filter((a) => a.attempt_state === "passed").map((a) => asId(a.course_id))),
    courseAttemptStates: new Map([...latest].map(([courseId, attempt]) => [courseId, attempt.attempt_state])),
    passedCredits: calculatePassedCredits(before, (courseId) => asId(courseId)),
    student,
  };
  return (courseId) => evaluateRequisites((bylawData?.requisites.get(courseId) ?? []).flat(), context) === "satisfied";
}

// The sheet slots a student can register from: this term's slot, plus course slots of the same
// term type from the previous study year that the student attempted and did not pass (carry-over:
// failed or withdrawn). A course never attempted is not carried over: it is mostly a data gap
// (placement, skipped codes), not demand. Only the previous year: on Fall 2026 it gave the
// lowest error (older years over-count). shortcut: only same-term-type slots, so an earlier
// spring course owed in a fall run waits for the next spring; upgrade if the coordinator wants it.
export function slotForStudent(student, bylawData, targetTerm, attempts, behindRates = null) {
  if (!student.plan_template_id) return [];
  const { study_year: studyYear } = planningPosition(attempts, targetTerm);
  const passed = new Set(attempts.filter((a) => a.attempt_state === "passed").map((a) => asId(a.course_id)));
  const owed = new Set(attempts.filter((a) => ["failed", "withdrawn"].includes(a.attempt_state)).map((a) => asId(a.course_id)));
  const attempted = new Set(attempts.map((a) => asId(a.course_id)));
  const sameType = bylawData.slots.filter((slot) => asId(slot.plan_template_id) === asId(student.plan_template_id)
    && normalized(slot.term_type) === normalized(targetTerm.term_type));
  const anyType = bylawData.slots.filter((slot) => asId(slot.plan_template_id) === asId(student.plan_template_id));
  const regular = sameType.filter((slot) => Number(slot.study_year) === studyYear
    || (Number(slot.study_year) === studyYear - 1 && slot.course_id != null && owed.has(asId(slot.course_id)) && !passed.has(asId(slot.course_id))));
  if (!behindRates) return regular;
  // Behind plan: an earlier-year course never attempted, at the past rate of such students (null rate: none).
  const have = new Set(regular.map((slot) => asId(slot.course_id)));
  const behind = [];
  for (const slot of anyType) {
    if (slot.course_id == null || Number(slot.study_year) >= studyYear) continue;
    const id = asId(slot.course_id);
    const rate = behindRates.get(id);
    if (rate == null || have.has(id) || attempted.has(id)) continue;
    have.add(id);
    behind.push({ ...slot, behindRate: rate });
  }
  return [...regular, ...behind];
}

function buildElectiveState(slot, bylawData, attempts) {
  const pool = bylawData.electivePools.get(asId(slot.elective_pool_id)) ?? [];
  const chooseCount = Number(pool[0]?.choose_count ?? 0);
  const memberIds = new Set(pool.filter((member) => member.course_id != null).map((member) => asId(member.course_id)));
  const passedMembers = new Set(attempts.filter((attempt) => attempt.attempt_state === "passed" && memberIds.has(asId(attempt.course_id))).map((attempt) => asId(attempt.course_id)));
  const complete = chooseCount > 0 && passedMembers.size >= chooseCount;
  let reserveCredits = null;
  let reserveFlag = null;
  const members = pool.filter((member) => member.course_id != null);
  if (members.length) {
    const creditValues = new Set(members.map((member) => String(member.credits)));
    const flags = new Set(members.map((member) => member.counts_toward_registration_cap == null ? "null" : String(member.counts_toward_registration_cap)));
    if (creditValues.size === 1 && flags.size === 1 && !flags.has("null")) {
      reserveCredits = chooseCount * Number(members[0].credits);
      reserveFlag = members[0].counts_toward_registration_cap;
    }
  }
  return { complete, reserveCredits, reserveFlag, hasUnknownCapFlag: reserveCredits == null && members.length > 0 };
}

function buildStudentLines(student, context) {
  const { target, attempts, bylawData, historicalData, courseById, slots, targetPreviousOrder } = context;
  const bylawCode = student.bylaw_code;
  const oldBylaw = bylawCode === "old_cs";
  const regularSemesters = countRegularSemestersBeforeTarget(attempts, target);
  const latestByCourse = lastAttemptByCourse(attempts);
  const passedCourseIds = new Set(attempts.filter((attempt) => attempt.attempt_state === "passed").map((attempt) => asId(attempt.course_id)));
  const courseAttemptStates = new Map([...latestByCourse].map(([courseId, attempt]) => [courseId, attempt.attempt_state]));
  const passedCredits = calculatePassedCredits(attempts, (courseId) => asId(courseId));
  const cgpa = calculateCgpa(attempts);
  const requisitesByCourse = bylawData.requisites;
  const candidatesByCourse = new Map();
  const poolReservations = [];
  let noSheetDemand = !student.plan_template_id;

  for (const slot of slots) {
    if (slot.elective_pool_id != null) {
      const elective = buildElectiveState(slot, bylawData, attempts);
      if (!elective.complete) {
        noSheetDemand = true;
        poolReservations.push({ ...elective, position: Number(slot.position), poolId: Number(slot.elective_pool_id) });
      }
      continue;
    }
    if (slot.course_id == null) continue;
    const courseId = asId(slot.course_id);
    const course = courseById.get(courseId);
    if (!course) continue;
    const previous = candidatesByCourse.get(courseId);
    if (!previous || Number(slot.position) < Number(previous.slot.position)) candidatesByCourse.set(courseId, { slot, course });
  }
  const lines = [];
  for (const [courseId, { slot, course }] of candidatesByCourse) {
    const requisites = requisitesByCourse.get(courseId) ?? [];
    // CSCI 495 "or concurrent" (old bylaw wording): the credits of this term's other sheet courses count as passed for its
    // credit requisite. Backtest 2026-12-20: held-out mean WAPE 0.343 -> 0.326, Fall 2026 0.355 -> 0.322. Omar to confirm.
    const concurrent = course.code === "CSCI 495"
      ? [...candidatesByCourse.values()].filter((c) => c.course.id !== course.id).reduce((t, c) => t + Number(c.course.credits ?? 0), 0)
      : 0;
    const eligibility = evaluateRequisites(requisites.flat(), { passedCourseIds, courseAttemptStates, passedCredits: passedCredits + concurrent, student });
    const latestStudentTermOrder = attempts.length ? Math.max(...attempts.map((attempt) => Number(attempt.term_order))) : null;
    const targetIsNextTerm = latestStudentTermOrder != null && targetPreviousOrder != null && latestStudentTermOrder === targetPreviousOrder;
    const prereqStates = prerequisiteStateMap(requisites, latestByCourse, passedCourseIds);
    const inProgressIds = Object.entries(prereqStates).filter(([, state]) => state === "in_progress").map(([id]) => id);
    const hasInProgress = inProgressIds.length > 0;
    const simulatedPassed = new Set([...passedCourseIds, ...inProgressIds]);
    const eligibleIfInProgressPass = evaluateRequisites(requisites.flat(), { passedCourseIds: simulatedPassed, courseAttemptStates, passedCredits, student });
    const canBeAvailableIfPass = hasInProgress && eligibleIfInProgressPass === "satisfied"
      && Object.values(prereqStates).every((state) => ["passed", "in_progress"].includes(state));
    const stats = historicalData.stats.get(courseId) ?? { attemptCount: 0, passRate: null, failRate: null, repeatRate: null };
    const offeringSet = historicalData.offerings.get(courseId) ?? new Set();
    const pair = evaluateForecastPair({
      studentId: Number(student.student_id),
      courseId: Number(course.id),
      bylawCode,
      targetTermType: target.term_type,
      targetIsNextTerm,
      slot: { ...slot, termType: slot.term_type, electivePoolId: slot.elective_pool_id, chosen: true },
      offeringHistory: [...offeringSet],
      attempts,
      eligibleNow: eligibility === "satisfied",
      prerequisites: requisites,
      historicalPassRate: stats.passRate,
      historicalFailRate: stats.failRate,
      historicalRepeatRate: stats.repeatRate,
      historyAttemptCount: stats.attemptCount,
      repeatIntention: null,
      method: stats.attemptCount >= 30 ? "rates" : "simple_count",
      // No max-attempts / repeat-ban rule exists in the agreed spec; do not
      // confuse prerequisite eligibility for a new course with repeat eligibility.
      eligibleToRepeat: true,
      availableIfInProgressPass: canBeAvailableIfPass,
      prerequisitePassRates: Object.fromEntries([...new Set(requisites.flat().filter((req) => req.required_course_id != null).map((req) => asId(req.required_course_id)))].map((id) => [id, historicalData.stats.get(id)?.passRate ?? null])),
      prerequisiteAttemptCounts: Object.fromEntries([...new Set(requisites.flat().filter((req) => req.required_course_id != null).map((req) => asId(req.required_course_id)))].map((id) => [id, historicalData.stats.get(id)?.attemptCount ?? 0])),
      prerequisiteStates: prereqStates,
      allSummerTermsCount: bylawData.summerTermsCount,
      summerTermsWithHistory: Number(bylawData.offeringRows.find((row) => asId(row.course_id) === courseId && normalized(row.term_type) === "summer")?.term_count ?? 0),
    });
    if (pair) {
      lines.push({
        ...pair,
        studentId: Number(student.student_id),
        courseId: Number(course.id),
        credits: Number(course.credits),
        // Behind-plan courses walk the credit cap after the sheet courses: the cap counts full credits, not p.
        position: Number(slot.position) + (slot.behindRate != null ? 1000 : 0),
        countsTowardRegistrationCap: course.counts_toward_registration_cap,
        firstYearUndefined: oldBylaw && attempts.length === 0,
      });
    } else if (eligibility === "unresolved") {
      lines.push({ ...makeUnresolved(Number(student.student_id), Number(course.id), "prerequisite_unknown"), credits: Number(course.credits), position: Number(slot.position), countsTowardRegistrationCap: course.counts_toward_registration_cap, firstYearUndefined: oldBylaw && attempts.length === 0 });
    }
  }

  const remainingGraduationCredits = Math.max(0, Number(student.graduation_credits) - passedCredits);
  const courseCandidateCredits = lines.filter((line) => !line.isUnresolved && line.p != null && Number(line.p) > 0)
    .reduce((sum, line) => sum + Number(line.credits ?? 0), 0);
  const electiveCandidateCredits = poolReservations.reduce((sum, reservation) => sum + Number(reservation.reserveCredits ?? 0), 0);
  const sheetCredits = courseCandidateCredits + electiveCandidateCredits;
  const graduating = remainingGraduationCredits > 0 && remainingGraduationCredits <= sheetCredits;
  const cap = matchCreditLimit({ limits: bylawData.limits, bylawCode, termType: target.term_type, cgpa, regularSemesters, firstSemester: attempts.length === 0, graduating });
  for (const reservation of poolReservations) {
    if (reservation.reserveFlag === true && reservation.reserveCredits != null) {
      lines.push({ studentId: Number(student.student_id), courseId: -reservation.poolId, ruleNumber: null, p: 1,
        isUnresolved: false, unresolvedReason: null, method: "simple_count", trimmedByCap: false,
        credits: Number(reservation.reserveCredits), position: reservation.position, countsTowardRegistrationCap: true,
        isElectiveReservation: true, matchedCreditLimitId: cap.row?.id == null ? null : Number(cap.row.id) });
    } else if (reservation.hasUnknownCapFlag) {
      lines.push({ studentId: Number(student.student_id), courseId: -reservation.poolId, ruleNumber: null, p: 1,
        isUnresolved: false, unresolvedReason: null, method: "simple_count", trimmedByCap: false,
        credits: 0, position: reservation.position, countsTowardRegistrationCap: null,
        isElectiveReservation: true, matchedCreditLimitId: cap.row?.id == null ? null : Number(cap.row.id) });
    }
  }
  const cappedAll = applyStudentCreditCap(lines, {
    maximum: cap.maximum,
    termType: target.term_type,
    graduating,
    remainingGraduationCredits,
  }).map((line) => ({ ...line, matchedCreditLimitId: cap.row?.id == null ? null : Number(cap.row.id) }));
  const capped = cappedAll.filter((line) => !line.isElectiveReservation);
  const poolPicks = cappedAll.filter((line) => line.isElectiveReservation && !line.trimmedByCap).map((line) => -Number(line.courseId));
  return { lines: capped, poolPicks, noSheetDemand, graduating, cap, passedCredits, cgpa, regularSemesters,
    capFlagUnknownFromElective: poolReservations.some((reservation) => reservation.hasUnknownCapFlag) };
}

const SIZE_KEYS = {
  lecture: "lecture",
  tutorial: "tutorial",
  computing_lab: "computingLab",
  physics_circuits_lab: "physicsOrCircuitsLab",
};

// The class sizes of the class_size table: the defaults, and the overrides of single courses.
// A component with no row keeps the built-in size.
export async function loadClassSizes(client) {
  const { rows } = await client.query(
    "SELECT component, course_id, size FROM class_size",
  );
  const defaults = { ...FORECAST_CLASS_SIZES };
  const overrides = new Map();
  for (const row of rows) {
    const key = SIZE_KEYS[row.component];
    if (row.course_id == null) defaults[key] = row.size;
    else {
      const id = asId(row.course_id);
      overrides.set(id, { ...(overrides.get(id) ?? {}), [key]: row.size });
    }
  }
  return { defaults, overrides };
}

function aggregateByCourse(allLines, courseIds, courseById, bylawData, classSizes) {
  const result = new Map();
  for (const courseId of courseIds) {
    const course = courseById.get(asId(courseId));
    if (!course) continue;
    const lines = allLines.filter((line) => asId(line.courseId) === asId(courseId));
    const override = classSizes.overrides.get(asId(courseId));
    const components = componentsForSizing(bylawData.get(asId(course.bylaw_id))?.components.get(asId(courseId)) ?? [], override);
    const method = lines.some((line) => line.method === "rates") ? "rates" : "simple_count";
    result.set(asId(courseId), aggregateCourseForecast(lines, components, {
      method,
      classSizes: { ...classSizes.defaults, ...override },
    }));
  }
  return result;
}

const TERM_ORDER_SQL = "(t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END)";
const CS_SEATS_SQL = `FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id
  JOIN student s ON s.id = e.student_id JOIN program p ON p.id = s.program_id AND p.code = 'CS'`;

// Fallback for a sheet course the student-level rules give no demand at all (too little history for a rate, e.g.
// CSCI 495 and COMM 401 in a spring): last year's seats in the same season, scaled by CS students enrolled in the
// regular term before the target against the one before last year's term. Only with at least 5 seats last year.
// The row is labelled in source_reference. shortcut: course-level count, no per-student lines.
// Backtest 2026-12-20 (8 terms, WP withdrawn): error on all registered courses 0.528 -> 0.504, better in every term.
// Splitting pool-box demand over member courses by past same-season seats was also tried: 0.509 with the fallback,
// worse than the fallback alone in 5 of 8 terms (the box total itself is too low), so it was removed.
async function lastSeasonFallback(client, courseIds, target) {
  if (!courseIds.length) return new Map();
  const last = await client.query("SELECT id FROM academic_term WHERE academic_year = $1 AND term_type = $2", [Number(target.academic_year) - 1, target.term_type]);
  if (!last.rows.length) return new Map();
  const lastOrder = (Number(target.academic_year) - 1) * 10 + ({ spring: 1, summer: 2, fall: 3 }[normalized(target.term_type)]);
  const enrolledBefore = async (order) => Number((await client.query(
    `SELECT count(DISTINCT e.student_id)::int AS n ${CS_SEATS_SQL}
      WHERE e.academic_term_id = (SELECT t.id FROM academic_term t WHERE t.term_type <> 'summer' AND ${TERM_ORDER_SQL} < $1
                                   ORDER BY ${TERM_ORDER_SQL} DESC LIMIT 1)`, [order])).rows[0].n);
  const then = await enrolledBefore(lastOrder);
  const scale = then ? await enrolledBefore(Number(target.term_order)) / then : 1;
  const { rows } = await client.query(
    `SELECT e.course_id::text AS c, count(*)::int AS n ${CS_SEATS_SQL}
      WHERE e.academic_term_id = $1 AND e.course_id = ANY($2::bigint[]) GROUP BY 1 HAVING count(*) >= 5`,
    [last.rows[0].id, courseIds]);
  return new Map(rows.map((r) => [r.c, r.n * scale]));
}

// Share of the learned prediction in each course's number (the rest comes from the sheet rules). Backtest 2026-12-20,
// 8 terms, error on all registered courses: rules 0.504, prediction alone 0.510, 50/50 0.475 (better than rules in 6 of
// 8 terms; sections within one 91% -> 93%). Same-season weighting gave 0.473 (noise), so it is not used.
export const LEARNED_WEIGHT = 0.5;

export const PREDICT_SOURCE = "prediction v5";
export const NO_OUTSIDE_LABEL = "without students missing a prerequisite";
export const NO_ABOVE_CAP_LABEL = "without registrations above the credit cap";

// The course ids a coordinator marked as offered: they must exist and belong to the old bylaw (the only one with students).
async function validateOfferedCourses(db, ids) {
  const unique = [...new Set((ids ?? []).map(Number))];
  if (!unique.length) return [];
  const { rows } = await db.query(
    `SELECT c.id::int AS id, c.code FROM course c JOIN bylaw b ON b.id = c.bylaw_id AND b.code = 'old_cs'
      WHERE c.id = ANY($1::bigint[]) ORDER BY c.code`,
    [unique],
  );
  if (rows.length !== unique.length) throw new AppError(400, "INVALID_OFFERED_COURSE", "A marked course does not exist or is not an old-bylaw course.");
  return rows;
}

// The code a run was made with, stored in its label so a second run can be compared with it (a seed reproduces a run
// only within one version of the code). GIT_COMMIT wins; else the checkout's HEAD; else "unknown".
let codeVersionCache;
export function codeVersion() {
  if (codeVersionCache === undefined) {
    try { codeVersionCache = process.env.GIT_COMMIT?.slice(0, 12) || execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: path.dirname(fileURLToPath(import.meta.url)), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
    catch { codeVersionCache = "unknown"; }
  }
  return codeVersionCache;
}

// One course row from the prediction. Intake lines for starters before the target (adherence, forecastIntake) are not
// in the prediction, so they are added on top. The rules' student lines stay stored as evidence; the number is the
// prediction's. Sections are sized on the run's sizing level (P70 by default; mean or P80 by choice).
function predictedRow(c, aggregate, lines, courseId) {
  const extra = lines.filter((line) => line.intake && asId(line.courseId) === courseId).reduce((sum, line) => sum + Number(line.p), 0);
  const round = (v) => Number(Math.max(0, v).toFixed(2));
  const bySource = Object.fromEntries(Object.entries(c?.bySource ?? {}).filter(([, v]) => v >= 0.005).map(([k, v]) => [k, round(v)]));
  if (extra > 0) bySource.new_intake = round((bySource.new_intake ?? 0) + extra);
  return {
    headcount: round((c?.mean ?? 0) + extra),
    p70: round((c?.p70 ?? c?.p80 ?? 0) + extra),
    p80: round((c?.p80 ?? 0) + extra),
    low: round((c?.low ?? 0) + extra),
    high: round(Math.max((c?.high ?? 0) + extra, (c?.low ?? 0) + extra)),
    bySource,
  };
}

// Section sizing of prediction runs (2026-12-21, Omar): P70 by default. Backtest on Fall 2024-Fall 2025, checked on Spring
// and Fall 2026: P70 opened 18 fewer sections than P80 on the judged terms, exact 61% against 50%, 10 more students
// without a seat (none if a 60-seat section may stretch to 75). The coordinator can choose mean, P70 or P80.
export const SIZING_LEVELS = ["mean", "p70", "p80"];
export const DEFAULT_SIZING_LEVEL = "p70";
const SIZING_LABEL = { mean: "mean", p70: "P70", p80: "P80" };

export const FALLBACK_SOURCE = "phase1-baseline v1; last-season fallback (no student-level demand)";

export async function createForecastRun({ targetTermId, informationCutoffTermId, expectedIntake = [], fallback = true, learnedWeight = LEARNED_WEIGHT, predict = true, includeOutsidePrerequisites = true, includeAboveCapExceptions = true, offeredCourseIds = [], offeredEstimates = [], sizingLevel = DEFAULT_SIZING_LEVEL }) {
  // Phase times of every run are logged: one run of 2026-12-20 took 90 s and could not be reproduced (15-26 s since).
  const started = Date.now();
  const phases = {};
  const lap = (name) => { phases[name] = Date.now() - started - Object.values(phases).reduce((a, b) => a + b, 0); };
  const result = await transaction(async (client) => {
    const data = await loadForecastData(client, targetTermId, informationCutoffTermId);
    const { target, students, attemptsByStudent, perBylaw, historicalByBylaw, courseById, targetPreviousOrder, behindRates } = data;
    const targetCourseIds = new Set();
    for (const bylawData of perBylaw.values()) {
      for (const slot of bylawData.slots) {
        if (normalized(slot.term_type) === normalized(target.term_type) && slot.course_id != null) targetCourseIds.add(asId(slot.course_id));
      }
    }

    const allLines = [];
    let noSheetDemandStudentCount = 0;
    let electiveCapFlagUnknownStudentCount = 0;
    const poolHeadcount = new Map();
    for (const student of students) {
      const studentAttempts = (attemptsByStudent.get(asId(student.student_id)) ?? []).filter((attempt) => asId(attempt.course_id) && asId(attempt.course_id) !== "null");
      const bylawData = perBylaw.get(asId(student.bylaw_id));
      const historicalData = historicalByBylaw.get(asId(student.bylaw_id));
      const slots = slotForStudent(student, bylawData, target, studentAttempts, behindRates);
      const built = buildStudentLines(student, { target, attempts: studentAttempts, bylawData, historicalData, courseById, slots, targetPreviousOrder });
      if (built.noSheetDemand) noSheetDemandStudentCount += 1;
      if (built.capFlagUnknownFromElective) electiveCapFlagUnknownStudentCount += 1;
      allLines.push(...built.lines);
      for (const poolId of built.poolPicks) poolHeadcount.set(String(poolId), (poolHeadcount.get(String(poolId)) ?? 0) + 1);
    }
    lap("rules_ms");
    const intake = await validateIntake(client, expectedIntake, target);
    // Courses the coordinator marks as offered in the target season (they may have no history there).
    const marked = await validateOfferedCourses(client, offeredCourseIds);
    // A coordinator estimate only makes sense for a marked course, once per course.
    const estimates = new Map();
    for (const e of offeredEstimates) {
      const id = String(e.courseId);
      if (!marked.some((course) => String(course.id) === id) || estimates.has(id)) throw new AppError(400, "INVALID_OFFERED_ESTIMATE", "An estimate needs a marked course, once per course.");
      estimates.set(id, Number(e.headcount));
    }
    // Prediction (core logic v5, forecastPredict.service.js) when the target is the term right after the newest
    // registrations; null otherwise (further ahead), and the run keeps the rules-and-learned mix below.
    const startsInTarget = (start) => String(start.id) === String(target.id) && start.bylaw === "old_cs";
    const prediction = predict ? await predictForRun(client, {
      target: { academic_year: Number(target.academic_year), term_type: normalized(target.term_type) },
      cutoffOrder: Number(data.cutoff.term_order),
      intake: intake.filter(startsInTarget).reduce((sum, start) => sum + Number(start.count), 0),
      includeOutside: includeOutsidePrerequisites,
      includeAboveCap: includeAboveCapExceptions,
      markedOffered: marked.map((course) => String(course.id)),
    }) : null;
    lap("prediction_ms");
    const demand = await intakeDemand(client, prediction ? intake.filter((start) => !startsInTarget(start)) : intake, target, await loadAdherence(client, Number(data.cutoff.term_order)), perBylaw);
    allLines.push(...demand.lines);
    for (const [poolId, count] of demand.pools) poolHeadcount.set(poolId, (poolHeadcount.get(poolId) ?? 0) + count);

    // A course owed from another season's sheet slot (behind plan) that history shows offered in this season gets a row
    // too: students take CSCI 495 (a Fall sheet course) in Spring. Without this its demand was computed and dropped.
    for (const line of allLines) if (!line.synthetic && line.p > 0) targetCourseIds.add(asId(line.courseId));
    const fallbackIds = new Set();
    if (fallback && !prediction) {
      const withDemand = new Set(allLines.filter((line) => line.p > 0).map((line) => asId(line.courseId)));
      const sheetIds = new Set([...perBylaw.values()].flatMap((d) => d.slots.filter((s) => s.course_id != null).map((s) => asId(s.course_id))));
      const counts = await lastSeasonFallback(client, [...sheetIds].filter((id) => !withDemand.has(id)), target);
      for (const [courseId, p] of counts) {
        allLines.push({ courseId: Number(courseId), p, isUnresolved: false, method: "simple_count", synthetic: true });
        targetCourseIds.add(courseId);
        fallbackIds.add(courseId);
      }
    }
    // Prediction: the sheet rules above give one number per course; the learned model (forecastModel.service.js: the
    // same hard rules, then each student's chance learned from past terms) gives another; the row is the weighted mix.
    // Stored student lines stay the rules' lines (evidence); hand-entered intake is added in full, not mixed.
    const rulesByCourse = new Map();
    for (const line of allLines) if (!line.isUnresolved && line.p > 0) rulesByCourse.set(asId(line.courseId), (rulesByCourse.get(asId(line.courseId)) ?? 0) + Number(line.p));
    let learned = null;
    let sizingLines = allLines;
    if (learnedWeight > 0 && !prediction) {
      learned = learnedDemand(await loadModelData(client), target, data.cutoff).byCourse;
      for (const [id, h] of learned) if (h > 0 && courseById.has(id)) targetCourseIds.add(id);
      sizingLines = [
        ...allLines.map((line) => (line.intake || line.p == null ? line : { ...line, p: Number(line.p) * (1 - learnedWeight) })),
        ...[...learned].map(([id, h]) => ({ courseId: Number(id), p: h * learnedWeight, isUnresolved: false, method: "rates", synthetic: true })),
      ];
    }
    if (prediction) for (const [id, c] of prediction.courses) if (c.mean >= 0.5 && courseById.has(id)) targetCourseIds.add(id);
    if (prediction) for (const id of estimates.keys()) if (courseById.has(id)) targetCourseIds.add(id);
    // Per course: a marked course with a typed number says so; one without says its number is the model's rough guess.
    const markNote = (courseId) => (estimates.has(String(courseId)) ? `; coordinator estimate ${estimates.get(String(courseId))}` : marked.some((course) => String(course.id) === String(courseId)) ? "; marked offered, no estimate (low confidence)" : "");
    const sourceOf = (courseId) => {
      if (prediction) return `${PREDICT_SOURCE}; seed ${prediction.seed}, ${prediction.draws} draws; sections sized on ${SIZING_LABEL[sizingLevel]}${prediction.includeOutside ? "" : `; ${NO_OUTSIDE_LABEL}`}${prediction.includeAboveCap ? "" : `; ${NO_ABOVE_CAP_LABEL}`}${marked.length ? `; marked offered: ${marked.map((course) => course.code).join(", ")}` : ""}${markNote(courseId)}${prediction.cutoffMoved ? `; grades blank after ${prediction.gradesTerm ? `${prediction.gradesTerm.academic_year} ${prediction.gradesTerm.term_type}` : "the start"}, treated as in progress` : ""}; code ${codeVersion()}`;
      let base = fallbackIds.has(courseId) ? FALLBACK_SOURCE : "phase1-baseline v1";
      if (marked.length) base += "; marked offered courses and estimates not used (not a prediction run)";
      if (!learned) return base;
      return `${base}; ${Math.round(learnedWeight * 100)}% learned prediction (rules ${(rulesByCourse.get(courseId) ?? 0).toFixed(1)}, prediction ${(learned.get(courseId) ?? 0).toFixed(1)})`;
    };
    const classSizes = await loadClassSizes(client);
    const aggregates = aggregateByCourse(sizingLines, targetCourseIds, courseById, perBylaw, classSizes);
    const forecastRunId = randomUUID();
    const forecastIds = new Map();
    const insertForecastSql = await sql("insert_offering_forecast.sql");
    const insertLineSql = await sql("insert_forecast_line.sql");
    for (const courseId of targetCourseIds) {
      const course = courseById.get(courseId);
      if (!course) continue;
      const aggregate = aggregates.get(courseId);
      const typed = prediction ? estimates.get(String(courseId)) : undefined;
      const predicted = typed !== undefined ? { headcount: typed, p70: typed, p80: typed, low: typed, high: typed, bySource: typed > 0 ? { coordinator_estimate: typed } : {} } : prediction ? predictedRow(prediction.courses.get(courseId), aggregate, sizingLines, courseId) : null;
      // The number the sections are sized on: the mean (headcount), P70 or P80, as the coordinator chose.
      const sizedOn = predicted ? (sizingLevel === "mean" ? predicted.headcount : predicted[sizingLevel]) : null;
      const inserted = await client.query(insertForecastSql, [
        forecastRunId,
        targetTermId,
        course.id,
        informationCutoffTermId,
        predicted ? "rates" : aggregate.method,
        predicted?.headcount ?? aggregate.predicted_headcount,
        aggregate.lecture_class_size,
        aggregate.tutorial_class_size,
        aggregate.lab_class_size,
        predicted ? calculateImpliedSections(sizedOn, aggregate.lecture_class_size) : aggregate.implied_lecture_sections,
        predicted ? calculateImpliedSections(sizedOn, aggregate.tutorial_class_size) : aggregate.implied_tutorial_sections,
        predicted ? calculateImpliedSections(sizedOn, aggregate.lab_class_size) : aggregate.implied_lab_sections,
        aggregate.unresolved_pair_count,
        aggregate.null_cap_student_count,
        aggregate.first_year_undefined_student_count,
        aggregate.cap_flag_unknown_student_count,
        sourceOf(courseId),
        predicted?.p80 ?? null,
        predicted?.low ?? null,
        predicted?.high ?? null,
        predicted ? JSON.stringify(predicted.bySource) : null,
        predicted?.p70 ?? null,
        predicted ? sizingLevel : null,
      ]);
      forecastIds.set(courseId, Number(inserted.rows[0].id));
    }
    for (const line of allLines) {
      const forecastId = forecastIds.get(asId(line.courseId));
      if (!forecastId || line.synthetic) continue;
      await client.query(insertLineSql, [
        forecastId,
        line.studentId,
        line.isUnresolved ? null : line.ruleNumber,
        line.p,
        Boolean(line.isUnresolved),
        line.isUnresolved ? line.unresolvedReason : null,
        Boolean(line.trimmedByCap),
        line.matchedCreditLimitId,
      ]);
    }
    for (const start of intake) {
      await client.query("INSERT INTO forecast_run_intake (forecast_run_id, start_term_id, student_count, bylaw_code) VALUES ($1, $2, $3, $4)", [forecastRunId, start.id, start.count, start.bylaw]);
    }
    for (const [poolId, count] of poolHeadcount) {
      await client.query("INSERT INTO forecast_pool_line (forecast_run_id, elective_pool_id, predicted_headcount) VALUES ($1, $2, $3)", [forecastRunId, poolId, Number(count.toFixed(2))]);
    }
    lap("store_ms");
    const when = target;
    await notify(client, await userIdsWithRole(client, "coordinator"), {
      type: "forecast_ready",
      severity: "success",
      title: "Forecast run completed",
      body: `The forecast for ${termLabel(when.term_type, when.academic_year)} is ready.`,
      link: `/coordinator/forecast-runs/${forecastRunId}`,
      params: { run_id: forecastRunId, term_type: when.term_type, academic_year: when.academic_year },
    });
    return {
      forecast_run_id: forecastRunId,
      noSheetDemandStudentCount,
      electiveCapFlagUnknownStudentCount,
    };
  });
  lap("commit_ms");
  logger.info({ forecastRunId: result.forecast_run_id, ms: Date.now() - started, ...phases }, "forecast run timing");
  // Read back after the commit, in the same shape as the run list.
  const run = await findRun(result.forecast_run_id);
  return {
    ...(run ?? {
      forecast_run_id: result.forecast_run_id,
      academic_term_id: Number(targetTermId),
      information_cutoff_term_id: Number(informationCutoffTermId),
      status: "completed",
      course_count: 0,
      incomplete_course_count: 0,
    }),
    // Only known while the run is computed; it is not stored.
    students_without_template: result.noSheetDemandStudentCount,
    elective_cap_flag_unknown_student_count: result.electiveCapFlagUnknownStudentCount,
  };
}

// One row per run. A run exists only once its transaction committed, so its status is
// always "completed". Who started it and the no-template count are not stored (null).
