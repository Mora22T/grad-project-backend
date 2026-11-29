import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { transaction } from "../utils/transaction.js";
import { AppError } from "../utils/AppError.js";
import {
  aggregateCourseForecast,
  applyStudentCreditCap,
  assertCutoffPrecedesTarget,
  calculateCgpa,
  calculatePassedCredits,
  countRegularSemestersBeforeTarget,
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
  return { target, cutoff, students, attemptsByStudent, perBylaw, historicalByBylaw, courseById, targetPreviousOrder };
}

function slotForStudent(student, bylawData, targetTerm, attempts) {
  if (!student.plan_template_id) return [];
  const regularSemesters = countRegularSemestersBeforeTarget(attempts, targetTerm);
  const studyYear = Math.floor(regularSemesters / 2) + 1;
  return bylawData.slots.filter((slot) => asId(slot.plan_template_id) === asId(student.plan_template_id)
    && Number(slot.study_year) === studyYear
    && normalized(slot.term_type) === normalized(targetTerm.term_type));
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
        position: Number(slot.position),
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

function aggregateByCourse(allLines, courseIds, courseById, bylawData) {
  const result = new Map();
  for (const courseId of courseIds) {
    const course = courseById.get(asId(courseId));
    if (!course) continue;
    const lines = allLines.filter((line) => asId(line.courseId) === asId(courseId));
    const components = bylawData.get(asId(course.bylaw_id))?.components.get(asId(courseId)) ?? [];
    const method = lines.some((line) => line.method === "rates") ? "rates" : "simple_count";
    result.set(asId(courseId), aggregateCourseForecast(lines, components, { method }));
  }
  return result;
}

export async function createForecastRun({ targetTermId, informationCutoffTermId }) {
  return transaction(async (client) => {
    const data = await loadForecastData(client, targetTermId, informationCutoffTermId);
    const { target, students, attemptsByStudent, perBylaw, historicalByBylaw, courseById, targetPreviousOrder } = data;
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
      const slots = slotForStudent(student, bylawData, target, studentAttempts);
      const built = buildStudentLines(student, { target, attempts: studentAttempts, bylawData, historicalData, courseById, slots, targetPreviousOrder });
      if (built.noSheetDemand) noSheetDemandStudentCount += 1;
      if (built.capFlagUnknownFromElective) electiveCapFlagUnknownStudentCount += 1;
      allLines.push(...built.lines);
    }

    const aggregates = aggregateByCourse(allLines, targetCourseIds, courseById, perBylaw);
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
    return {
      forecast_run_id: forecastRunId,
      target_term_id: Number(targetTermId),
      information_cutoff_term_id: Number(informationCutoffTermId),
      course_count: forecastIds.size,
      students_without_sheet_demand: noSheetDemandStudentCount,
      elective_cap_flag_unknown_student_count: electiveCapFlagUnknownStudentCount,
    };
  });
}

export async function listForecastRuns({ termId }) {
  const { pool } = await import("../config/db.js");
  const { rows } = await pool.query(
    `SELECT f.forecast_run_id, f.academic_term_id AS target_term_id,
            f.information_cutoff_term_id, min(f.created_at) AS created_at,
            count(*)::int AS course_count
       FROM offering_forecast f
      WHERE f.academic_term_id=$1
      GROUP BY f.forecast_run_id, f.academic_term_id, f.information_cutoff_term_id
      ORDER BY min(f.created_at) DESC`, [termId]);
  return rows;
}

export async function listForecastCourses(runId) {
  const { pool } = await import("../config/db.js");
  const { rows } = await pool.query(
    `SELECT f.id AS offering_forecast_id, f.forecast_run_id, f.academic_term_id,
            f.information_cutoff_term_id, f.course_id, c.code AS course_code, c.title AS course_title,
            b.code AS bylaw_code, f.method, f.predicted_headcount,
            f.lecture_class_size, f.tutorial_class_size, f.lab_class_size,
            f.implied_lecture_sections, f.implied_tutorial_sections, f.implied_lab_sections,
            f.unresolved_pair_count, f.null_cap_student_count, f.first_year_undefined_student_count,
            f.cap_flag_unknown_student_count, f.is_incomplete, f.source_reference,
            d.lecture_open, d.tutorial_open, d.lab_open, d.decision_notes, d.approved_at
       FROM offering_forecast f JOIN course c ON c.id=f.course_id JOIN bylaw b ON b.id=c.bylaw_id
       LEFT JOIN offering_decision d ON d.course_id=f.course_id AND d.academic_term_id=f.academic_term_id
      WHERE f.forecast_run_id=$1::uuid
      ORDER BY b.code, c.code`, [runId]);
  return rows;
}

export async function getForecastCourseDetail(runId, courseId) {
  const { pool } = await import("../config/db.js");
  const forecast = await pool.query(
    `SELECT f.id AS offering_forecast_id, f.forecast_run_id, f.academic_term_id,
            f.information_cutoff_term_id, f.course_id, c.code AS course_code, c.title AS course_title,
            b.code AS bylaw_code, f.method, f.predicted_headcount, f.source_reference,
            f.is_incomplete, f.unresolved_pair_count, f.null_cap_student_count,
            f.first_year_undefined_student_count, f.cap_flag_unknown_student_count
       FROM offering_forecast f JOIN course c ON c.id=f.course_id JOIN bylaw b ON b.id=c.bylaw_id
      WHERE f.forecast_run_id=$1::uuid AND f.course_id=$2`, [runId, courseId]);
  if (!forecast.rows[0]) return null;
  const offeringForecastId = forecast.rows[0].offering_forecast_id;
  const [rules, unresolved, trimmed] = await Promise.all([
    pool.query(`SELECT rule_number, count(*)::int AS line_count, count(*) FILTER (WHERE trimmed_by_cap)::int AS trimmed_by_cap_count
                  FROM forecast_line WHERE offering_forecast_id=$1 AND NOT is_unresolved GROUP BY rule_number ORDER BY rule_number`, [offeringForecastId]),
    pool.query(`SELECT unresolved_reason, count(*)::int AS line_count FROM forecast_line
                 WHERE offering_forecast_id=$1 AND is_unresolved GROUP BY unresolved_reason ORDER BY unresolved_reason`, [offeringForecastId]),
    pool.query(`SELECT count(*)::int AS count FROM forecast_line WHERE offering_forecast_id=$1 AND trimmed_by_cap`, [offeringForecastId]),
  ]);
  return { ...forecast.rows[0], by_rule: rules.rows, unresolved_reasons: unresolved.rows, trimmed_by_cap_count: trimmed.rows[0]?.count ?? 0 };
}
