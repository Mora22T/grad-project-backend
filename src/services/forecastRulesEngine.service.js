import { notify, termLabel, userIdsWithRole } from "./notification.service.js";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { transaction } from "../utils/transaction.js";
import { AppError } from "../utils/AppError.js";
import { sortAndPage } from "../utils/list.js";
import { csvCell } from "./adminAudit.service.js";
import {
  FORECAST_CLASS_SIZES,
  aggregateCourseForecast,
  applyStudentCreditCap,
  assertCutoffPrecedesTarget,
  calculateCgpa,
  calculatePassedCredits,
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

function historyOfferingMap(rows) {
  const map = new Map();
  for (const row of rows) {
    const key = asId(row.course_id);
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
  const attempts = attemptsResult.rows;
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
    const eligibility = evaluateRequisites(requisites.flat(), { passedCourseIds, courseAttemptStates, passedCredits, student });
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
  return { lines: capped, noSheetDemand, graduating, cap, passedCredits, cgpa, regularSemesters,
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
    const components = bylawData.get(asId(course.bylaw_id))?.components.get(asId(courseId)) ?? [];
    const method = lines.some((line) => line.method === "rates") ? "rates" : "simple_count";
    result.set(asId(courseId), aggregateCourseForecast(lines, components, {
      method,
      classSizes: { ...classSizes.defaults, ...classSizes.overrides.get(asId(courseId)) },
    }));
  }
  return result;
}

export async function createForecastRun({ targetTermId, informationCutoffTermId }) {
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
    for (const student of students) {
      const studentAttempts = (attemptsByStudent.get(asId(student.student_id)) ?? []).filter((attempt) => asId(attempt.course_id) && asId(attempt.course_id) !== "null");
      const bylawData = perBylaw.get(asId(student.bylaw_id));
      const historicalData = historicalByBylaw.get(asId(student.bylaw_id));
      const slots = slotForStudent(student, bylawData, target, studentAttempts, behindRates);
      const built = buildStudentLines(student, { target, attempts: studentAttempts, bylawData, historicalData, courseById, slots, targetPreviousOrder });
      if (built.noSheetDemand) noSheetDemandStudentCount += 1;
      if (built.capFlagUnknownFromElective) electiveCapFlagUnknownStudentCount += 1;
      allLines.push(...built.lines);
    }

    const classSizes = await loadClassSizes(client);
    const aggregates = aggregateByCourse(allLines, targetCourseIds, courseById, perBylaw, classSizes);
    const forecastRunId = randomUUID();
    const forecastIds = new Map();
    const insertForecastSql = await sql("insert_offering_forecast.sql");
    const insertLineSql = await sql("insert_forecast_line.sql");
    for (const courseId of targetCourseIds) {
      const course = courseById.get(courseId);
      if (!course) continue;
      const aggregate = aggregates.get(courseId);
      const inserted = await client.query(insertForecastSql, [
        forecastRunId,
        targetTermId,
        course.id,
        informationCutoffTermId,
        aggregate.method,
        aggregate.predicted_headcount,
        aggregate.lecture_class_size,
        aggregate.tutorial_class_size,
        aggregate.lab_class_size,
        aggregate.implied_lecture_sections,
        aggregate.implied_tutorial_sections,
        aggregate.implied_lab_sections,
        aggregate.unresolved_pair_count,
        aggregate.null_cap_student_count,
        aggregate.first_year_undefined_student_count,
        aggregate.cap_flag_unknown_student_count,
        "phase1-baseline v1",
      ]);
      forecastIds.set(courseId, Number(inserted.rows[0].id));
    }
    for (const line of allLines) {
      const forecastId = forecastIds.get(asId(line.courseId));
      if (!forecastId) continue;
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
const RUN_ROWS = `
  SELECT f.forecast_run_id AS id, f.forecast_run_id, f.academic_term_id::int AS academic_term_id,
         f.information_cutoff_term_id::int AS information_cutoff_term_id,
         'completed' AS status, min(f.source_reference) AS method_label,
         NULL::text AS started_by_name, min(f.created_at) AS started_at,
         max(f.created_at) AS finished_at, count(*)::int AS course_count,
         count(*) FILTER (WHERE f.is_incomplete)::int AS incomplete_course_count,
         NULL::int AS students_without_template, NULL::text AS error_message,
         t.term_type, t.academic_year, ct.term_type AS cutoff_term_type,
         ct.academic_year AS cutoff_academic_year
    FROM offering_forecast f
    JOIN academic_term t ON t.id = f.academic_term_id
    JOIN academic_term ct ON ct.id = f.information_cutoff_term_id`;
const RUN_GROUP = `
   GROUP BY f.forecast_run_id, f.academic_term_id, f.information_cutoff_term_id,
            t.term_type, t.academic_year, ct.term_type, ct.academic_year`;

async function db() {
  return (await import("../config/db.js")).pool;
}

async function findRun(runId) {
  const { rows } = await (await db()).query(
    `${RUN_ROWS} WHERE f.forecast_run_id = $1::uuid ${RUN_GROUP}`,
    [runId],
  );
  return rows[0] ?? null;
}

// GET /api/forecast-runs?termId=: the target term's runs, newest first, one page.
export async function listForecastRuns({ termId, page, page_size }) {
  const { rows } = await (await db()).query(
    `${RUN_ROWS} WHERE f.academic_term_id = $1 ${RUN_GROUP} ORDER BY min(f.created_at) DESC`,
    [termId],
  );
  const start = (page - 1) * page_size;
  return { items: rows.slice(start, start + page_size), total: rows.length, page, page_size };
}

// The latest decision for each course of the term, keyed by course id.
async function decisionsFor(termId) {
  const { rows } = await (await db()).query(
    `SELECT id::int AS id, course_id::int AS course_id, lecture_open, tutorial_open, lab_open,
            decision_notes, approved_by_name, approved_at
       FROM offering_decision WHERE academic_term_id = $1`,
    [termId],
  );
  return new Map(rows.map((row) => [row.course_id, row]));
}

const decided = (decision) =>
  decision != null &&
  [decision.lecture_open, decision.tutorial_open, decision.lab_open].some((flag) => flag !== null);

const COURSE_ROWS = `
  SELECT f.id::int AS offering_forecast_id, f.forecast_run_id,
         f.academic_term_id::int AS academic_term_id,
         f.information_cutoff_term_id::int AS information_cutoff_term_id,
         f.course_id::int AS course_id, c.code AS course_code, c.title AS course_title,
         c.credits, b.code AS bylaw_code, f.method, f.predicted_headcount,
         f.lecture_class_size, f.tutorial_class_size, f.lab_class_size,
         f.implied_lecture_sections, f.implied_tutorial_sections, f.implied_lab_sections,
         f.unresolved_pair_count, f.null_cap_student_count,
         f.first_year_undefined_student_count, f.cap_flag_unknown_student_count,
         f.is_incomplete, f.source_reference, f.created_at,
         COALESCE((SELECT array_agg(DISTINCT l.rule_number ORDER BY l.rule_number)
                     FROM forecast_line l
                    WHERE l.offering_forecast_id = f.id AND l.rule_number IS NOT NULL), '{}') AS rule_numbers
    FROM offering_forecast f
    JOIN course c ON c.id = f.course_id
    JOIN bylaw b ON b.id = c.bylaw_id`;

export const COURSE_SORT_FIELDS = [
  "course_code",
  "course_title",
  "bylaw_code",
  "predicted_headcount",
  "unresolved_pair_count",
];

// GET /api/forecast-runs/:runId/courses: one page of the run's course rows, with the
// coordinator's decision for the same course and term. Null when the run does not exist.
export async function listForecastCourses(runId, filters) {
  const { rows } = await (await db()).query(
    `${COURSE_ROWS} WHERE f.forecast_run_id = $1::uuid ORDER BY b.code, c.code`,
    [runId],
  );
  if (!rows.length) return null;
  const decisions = await decisionsFor(rows[0].academic_term_id);
  const text = (filters.q ?? "").toLowerCase();
  const items = rows
    .map((row) => {
      const decision = decisions.get(row.course_id) ?? null;
      return {
        ...row,
        predicted_headcount_number: Number(row.predicted_headcount),
        decision_status: decided(decision) ? "decided" : "pending",
        decision,
      };
    })
    .filter(
      (row) =>
        (!text ||
          row.course_code.toLowerCase().includes(text) ||
          row.course_title.toLowerCase().includes(text)) &&
        (!filters.bylaw_code || row.bylaw_code === filters.bylaw_code) &&
        (!filters.method || row.method === filters.method) &&
        (filters.is_incomplete === undefined || row.is_incomplete === filters.is_incomplete) &&
        (!filters.decision_status || row.decision_status === filters.decision_status) &&
        (filters.has_unresolved === undefined ||
          row.unresolved_pair_count > 0 === filters.has_unresolved),
    );
  // Headcount is numeric text from pg; sort it as a number.
  const sortField = filters.sort.replace(/^-/, "");
  const sortable = items.map((row) =>
    sortField === "predicted_headcount"
      ? { ...row, predicted_headcount: row.predicted_headcount_number }
      : row,
  );
  const sorted = sortAndPage(sortable, filters, COURSE_SORT_FIELDS);
  const byId = new Map(items.map((row) => [row.offering_forecast_id, row]));
  return {
    ...sorted,
    items: sorted.items.map((row) => {
      const { predicted_headcount_number: _n, ...original } = byId.get(row.offering_forecast_id);
      return original;
    }),
  };
}

// GET /api/forecast-runs/:runId/courses/:courseId: one course's aggregates by rule, with
// no student ids (evidence-format.md). Null when the course is not in the run.
export async function getForecastCourseDetail(runId, courseId) {
  const pool = await db();
  const { rows } = await pool.query(
    `${COURSE_ROWS} WHERE f.forecast_run_id = $1::uuid AND f.course_id = $2`,
    [runId, courseId],
  );
  const row = rows[0];
  if (!row) return null;
  const [rules, unresolved, components, decisions] = await Promise.all([
    pool.query(
      `SELECT rule_number, count(*)::int AS line_count,
              count(*) FILTER (WHERE trimmed_by_cap)::int AS trimmed_by_cap_count
         FROM forecast_line WHERE offering_forecast_id = $1 AND NOT is_unresolved
        GROUP BY rule_number ORDER BY rule_number`,
      [row.offering_forecast_id],
    ),
    pool.query(
      `SELECT unresolved_reason, count(*)::int AS line_count FROM forecast_line
        WHERE offering_forecast_id = $1 AND is_unresolved
        GROUP BY unresolved_reason ORDER BY unresolved_reason`,
      [row.offering_forecast_id],
    ),
    pool.query(
      `SELECT component_type, weekly_contact_hours, lab_kind FROM course_component
        WHERE course_id = $1 ORDER BY component_type`,
      [courseId],
    ),
    decisionsFor(row.academic_term_id),
  ]);
  const { rule_numbers: _ruleNumbers, ...forecast } = row;
  return {
    ...forecast,
    course: {
      id: row.course_id,
      code: row.course_code,
      title: row.course_title,
      credits: row.credits,
      bylaw_code: row.bylaw_code,
    },
    components: components.rows,
    by_rule: rules.rows,
    unresolved_reasons: unresolved.rows,
    line_count_total:
      rules.rows.reduce((sum, r) => sum + r.line_count, 0) +
      unresolved.rows.reduce((sum, r) => sum + r.line_count, 0),
    trimmed_by_cap_total: rules.rows.reduce((sum, r) => sum + r.trimmed_by_cap_count, 0),
    decision: decisions.get(row.course_id) ?? null,
  };
}

const EXPORT_COLUMNS = [
  "run_id", "run_created_at", "target_term_year", "target_term_type", "cutoff_term_year",
  "cutoff_term_type", "course_code", "course_title", "credits", "bylaw_code", "method",
  "predicted_headcount", "lecture_class_size", "tutorial_class_size", "lab_class_size",
  "implied_lecture_sections", "implied_tutorial_sections", "implied_lab_sections",
  "unresolved_pair_count", "null_cap_student_count", "first_year_undefined_student_count",
  "cap_flag_unknown_student_count", "is_incomplete", "lines_rule_1", "lines_rule_2",
  "lines_rule_3", "lines_rule_4", "lines_rule_5", "lines_rule_6", "lines_unresolved",
  "lines_trimmed_by_cap", "source_reference",
];

// GET /api/forecast-runs/export: every course row of the term's runs (or one run), newest run
// first, all result columns plus the pair-line counts per rule. No student ids (evidence-format.md).
export async function exportForecastCsv({ termId, runId }) {
  const { rows } = await (await db()).query(
    `SELECT f.forecast_run_id AS run_id, f.created_at AS run_created_at,
            t.academic_year AS target_term_year, t.term_type AS target_term_type,
            ct.academic_year AS cutoff_term_year, ct.term_type AS cutoff_term_type,
            c.code AS course_code, c.title AS course_title, c.credits, b.code AS bylaw_code,
            f.method, f.predicted_headcount, f.lecture_class_size, f.tutorial_class_size,
            f.lab_class_size, f.implied_lecture_sections, f.implied_tutorial_sections,
            f.implied_lab_sections, f.unresolved_pair_count, f.null_cap_student_count,
            f.first_year_undefined_student_count, f.cap_flag_unknown_student_count,
            f.is_incomplete,
            count(*) FILTER (WHERE l.rule_number = 1) AS lines_rule_1,
            count(*) FILTER (WHERE l.rule_number = 2) AS lines_rule_2,
            count(*) FILTER (WHERE l.rule_number = 3) AS lines_rule_3,
            count(*) FILTER (WHERE l.rule_number = 4) AS lines_rule_4,
            count(*) FILTER (WHERE l.rule_number = 5) AS lines_rule_5,
            count(*) FILTER (WHERE l.rule_number = 6) AS lines_rule_6,
            count(*) FILTER (WHERE l.is_unresolved) AS lines_unresolved,
            count(*) FILTER (WHERE l.trimmed_by_cap) AS lines_trimmed_by_cap,
            f.source_reference
       FROM offering_forecast f
       JOIN academic_term t ON t.id = f.academic_term_id
       JOIN academic_term ct ON ct.id = f.information_cutoff_term_id
       JOIN course c ON c.id = f.course_id
       JOIN bylaw b ON b.id = c.bylaw_id
       LEFT JOIN forecast_line l ON l.offering_forecast_id = f.id
      WHERE f.academic_term_id = $1 AND ($2::uuid IS NULL OR f.forecast_run_id = $2::uuid)
      GROUP BY f.id, t.id, ct.id, c.id, b.id
      ORDER BY f.created_at DESC, f.forecast_run_id, b.code, c.code`,
    [termId, runId ?? null],
  );
  const lines = [EXPORT_COLUMNS.join(",")];
  for (const row of rows) lines.push(EXPORT_COLUMNS.map((c) => csvCell(row[c])).join(","));
  return `${lines.join("\n")}\n`;
}
