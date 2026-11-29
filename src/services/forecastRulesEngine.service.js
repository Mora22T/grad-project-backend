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
  evaluateEmpiricalForecastPair,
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

  const [studentsResult, attemptsResult, offeringHistoryResult, historicalTermsResult] = await Promise.all([
    runQuery(client, "forecast_students.sql"),
    runQuery(client, "student_attempts_before_cutoff.sql", [cutoffTermId]),
    runQuery(client, "course_offering_history.sql", [cutoffTermId]),
    runQuery(client, "academic_terms_before_cutoff.sql", [cutoffTermId]),
  ]);
  const students = studentsResult.rows;
  const cutoffOrder = Number(cutoff.term_order);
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
    const [slots, requisites, limits, components, grades, electivePools, summerTerms, templates] = await Promise.all([
      runQuery(client, "template_slots_ordered.sql", [bylawId]),
      runQuery(client, "course_requisites_grouped.sql", [bylawId]),
      runQuery(client, "credit_limits_for_bylaw.sql", [bylawId]),
      runQuery(client, "course_components.sql", [bylawId]),
      runQuery(client, "grade_scale_for_bylaw.sql", [bylawId]),
      runQuery(client, "elective_pool_members.sql", [bylawId]),
      client.query(
        `SELECT count(*)::int AS count FROM academic_term t
          WHERE t.term_type='summer' AND (t.academic_year * 10 + 2) <= $1`, [cutoffOrder]),
      client.query(
        `SELECT pt.id, pt.bylaw_id, pt.track_id, pt.english_path, pt.math_path
           FROM plan_template pt
           JOIN program p ON p.id = pt.program_id
          WHERE pt.bylaw_id = $1 AND p.code = 'CS'
          ORDER BY pt.id`, [bylawId]),
    ]);
    perBylaw.set(bylawId, {
      slots: slots.rows,
      templates: templates.rows,
      requisites: groupRequisites(requisites.rows),
      limits: limits.rows,
      components: groupBy(components.rows, (row) => asId(row.course_id)),
      grades: grades.rows,
      electivePools: groupBy(electivePools.rows, (row) => asId(row.elective_pool_id)),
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
      offerings: historyOfferingMap(data.offeringRows),
    });
  }
  const historicalOpportunityStats = buildHistoricalOpportunityStats({
    students,
    attemptsByStudent,
    perBylaw,
    courseById,
    historicalTerms: historicalTermsResult.rows,
  });
  return { target, cutoff, students, attemptsByStudent, perBylaw, historicalByBylaw, historicalOpportunityStats, courseById };
}

function slotForStudent(student, bylawData, targetTerm, attempts) {
  const regularSemesters = countRegularSemestersBeforeTarget(attempts, targetTerm);
  const studyYear = Math.floor(regularSemesters / 2) + 1;
  const inTargetPeriod = (slot) => Number(slot.study_year) === studyYear
    && normalized(slot.term_type) === normalized(targetTerm.term_type);

  // Prefer the exact template whenever the student's academic attributes resolve one.
  if (student.plan_template_id != null) {
    return bylawData.slots.filter((slot) =>
      asId(slot.plan_template_id) === asId(student.plan_template_id) && inTargetPeriod(slot));
  }

  // Missing attributes must not silently discard the student. Find every template
  // consistent with the attributes we do know, then use only courses present in
  // every compatible template. This conservative fallback avoids guessing a track
  // or counting track-specific/elective courses for a student whose path is unknown.
  const compatibleTemplates = (bylawData.templates ?? []).filter((template) =>
    asId(template.bylaw_id) === asId(student.bylaw_id)
      && (student.track_id == null || asId(template.track_id) === asId(student.track_id))
      && (student.english_path == null || normalized(template.english_path) === normalized(student.english_path))
      && (student.math_path == null || normalized(template.math_path) === normalized(student.math_path)));

  if (compatibleTemplates.length === 0) return [];
  const templateIds = compatibleTemplates.map((template) => asId(template.id));
  const slotsByTemplate = templateIds.map((templateId) => bylawData.slots.filter((slot) =>
    asId(slot.plan_template_id) === templateId && inTargetPeriod(slot)));

  if (slotsByTemplate.length === 1) return slotsByTemplate[0];

  const courseSets = slotsByTemplate.map((slots) => new Set(
    slots.filter((slot) => slot.course_id != null).map((slot) => asId(slot.course_id))));
  const commonCourseIds = new Set([...courseSets[0]].filter((courseId) =>
    courseSets.every((courseSet) => courseSet.has(courseId))));
  const firstTemplateSlots = slotsByTemplate[0];
  return firstTemplateSlots.filter((slot) =>
    slot.course_id != null && commonCourseIds.has(asId(slot.course_id)));
}

function opportunityKey(bylawId, courseId, termType, category) {
  return `${asId(bylawId)}|${asId(courseId)}|${normalized(termType)}|${category}`;
}

function globalOpportunityKey(bylawId, termType, category) {
  return `${asId(bylawId)}|${normalized(termType)}|${category}`;
}

/**
 * Estimate registration probabilities from historical student-term opportunities.
 * An opportunity enters the denominator only when the course appeared in the
 * student's plan for that term and its prerequisites were satisfied using only
 * attempts strictly before that historical term. Registrations in that term are
 * the observed outcome. This avoids using pass rates as a proxy for registration.
 */
function buildHistoricalOpportunityStats({ students, attemptsByStudent, perBylaw, courseById, historicalTerms }) {
  const byCourse = new Map();
  const global = new Map();
  const increment = (map, key, registered) => {
    const row = map.get(key) ?? { opportunities: 0, registrations: 0 };
    row.opportunities += 1;
    if (registered) row.registrations += 1;
    map.set(key, row);
  };

  const orderedTerms = [...(historicalTerms ?? [])].sort((a, b) => Number(a.term_order) - Number(b.term_order));
  for (const student of students) {
    const bylawData = perBylaw.get(asId(student.bylaw_id));
    if (!bylawData) continue;
    const studentHistory = attemptsByStudent.get(asId(student.student_id)) ?? [];
    for (const term of orderedTerms) {
      if (student.cohort_year != null && Number(student.cohort_year) > Number(term.academic_year)) continue;
      const termOrderValue = Number(term.term_order);
      const before = studentHistory.filter((attempt) => Number(attempt.term_order) < termOrderValue);
      const passedCourseIds = new Set(before.filter((attempt) => attempt.attempt_state === "passed").map((attempt) => asId(attempt.course_id)));
      const latestByCourse = lastAttemptByCourse(before);
      const courseAttemptStates = new Map([...latestByCourse].map(([id, attempt]) => [id, attempt.attempt_state]));
      const passedCredits = calculatePassedCredits(before, (id) => asId(id));
      const slots = slotForStudent(student, bylawData, term, before);
      const candidates = new Map();

      for (const slot of slots) {
        if (slot.elective_pool_id != null) {
          const electiveState = buildElectiveState(slot, bylawData, before);
          if (electiveState.complete) continue;
          const pool = bylawData.electivePools.get(asId(slot.elective_pool_id)) ?? [];
          for (const member of pool) {
            if (member.course_id == null) continue;
            const id = asId(member.course_id);
            if (!candidates.has(id)) candidates.set(id, { slot: { ...slot, course_id: member.course_id }, isElective: true });
          }
        } else if (slot.course_id != null) {
          const id = asId(slot.course_id);
          if (!candidates.has(id)) candidates.set(id, { slot, isElective: false });
        }
      }

      // Failed/withdrawn/INC/active courses remain repeat opportunities even when
      // they are not on the student's normal study-year template slot.
      for (const [courseId, latest] of latestByCourse) {
        if (["passed", "not_started"].includes(latest.attempt_state) || candidates.has(courseId)) continue;
        const course = courseById.get(courseId);
        if (!course || asId(course.bylaw_id) !== asId(student.bylaw_id)) continue;
        const knownOfferingTerms = new Set((bylawData.offeringRows ?? [])
          .filter((row) => asId(row.course_id) === courseId)
          .map((row) => normalized(row.term_type)));
        if (knownOfferingTerms.size > 0 && !knownOfferingTerms.has(normalized(term.term_type))) continue;
        candidates.set(courseId, {
          slot: { course_id: course.id, term_type: term.term_type, position: 0, elective_pool_id: null },
          isElective: false,
        });
      }

      for (const [courseId, candidate] of candidates) {
        if (passedCourseIds.has(courseId)) continue;
        const requisites = bylawData.requisites.get(courseId) ?? [];
        const eligibility = evaluateRequisites(requisites.flat(), {
          passedCourseIds,
          courseAttemptStates,
          passedCredits,
          student,
        });
        if (eligibility !== "satisfied") continue;

        const latest = latestByCourse.get(courseId);
        const previouslyAttempted = Boolean(latest) && latest.attempt_state !== "not_started";
        const isRepeat = previouslyAttempted && latest.attempt_state !== "passed";
        const category = isRepeat ? "repeat" : (candidate.isElective ? "elective" : "first_time");
        const registered = studentHistory.some((attempt) =>
          asId(attempt.course_id) === courseId && Number(attempt.term_order) === termOrderValue
          && attempt.attempt_state !== "not_started");
        increment(byCourse, opportunityKey(student.bylaw_id, courseId, term.term_type, category), registered);
        increment(global, globalOpportunityKey(student.bylaw_id, term.term_type, category), registered);
        increment(byCourse, opportunityKey(student.bylaw_id, courseId, term.term_type, "any"), registered);
        increment(global, globalOpportunityKey(student.bylaw_id, term.term_type, "any"), registered);
      }
    }
  }
  return { byCourse, global };
}

function smoothedRegistrationProbability(stats, priorStats, defaultPrior = 0.25) {
  const priorStrength = 10;
  const prior = priorStats && priorStats.opportunities > 0
    ? (priorStats.registrations + defaultPrior * priorStrength) / (priorStats.opportunities + priorStrength)
    : defaultPrior;
  if (!stats || stats.opportunities === 0) return { probability: prior, opportunities: 0 };
  return {
    probability: (stats.registrations + prior * priorStrength) / (stats.opportunities + priorStrength),
    opportunities: stats.opportunities,
  };
}

function empiricalProbabilityFor({ stats, bylawId, courseId, termType, category }) {
  const courseStats = stats.byCourse.get(opportunityKey(bylawId, courseId, termType, category));
  const globalStats = stats.global.get(globalOpportunityKey(bylawId, termType, category));
  return smoothedRegistrationProbability(courseStats, globalStats);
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
  const { target, attempts, bylawData, historicalData, historicalOpportunityStats, courseById, slots } = context;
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
        const members = bylawData.electivePools.get(asId(slot.elective_pool_id)) ?? [];
        for (const member of members) {
          if (member.course_id == null) continue;
          const courseId = asId(member.course_id);
          if (passedCourseIds.has(courseId)) continue;
          const course = courseById.get(courseId);
          if (!course) continue;
          const previous = candidatesByCourse.get(courseId);
          if (!previous || Number(slot.position) < Number(previous.slot.position)) {
            candidatesByCourse.set(courseId, { slot: { ...slot, course_id: member.course_id }, course, isElective: true, isTemplateSlot: true });
          }
        }
      }
      continue;
    }
    if (slot.course_id == null) continue;
    const courseId = asId(slot.course_id);
    const course = courseById.get(courseId);
    if (!course) continue;
    const previous = candidatesByCourse.get(courseId);
    if (!previous || Number(slot.position) < Number(previous.slot.position)) candidatesByCourse.set(courseId, { slot, course, isElective: false, isTemplateSlot: true });
  }
  // A failed, withdrawn, incomplete, or still-active course may need repeating
  // even when it is not listed in the student's normal target-term plan slots.
  for (const [courseId, latest] of latestByCourse) {
    if (["passed", "not_started"].includes(latest.attempt_state) || candidatesByCourse.has(courseId)) continue;
    const course = courseById.get(courseId);
    if (!course || asId(course.bylaw_id) !== asId(student.bylaw_id)) continue;
    candidatesByCourse.set(courseId, {
      slot: { course_id: course.id, term_type: target.term_type, position: 0, elective_pool_id: null },
      course,
      isElective: false,
      isTemplateSlot: false,
    });
  }
  const lines = [];
  for (const [courseId, { slot, course, isElective = false, isTemplateSlot = false }] of candidatesByCourse) {
    const requisites = requisitesByCourse.get(courseId) ?? [];
    const eligibility = evaluateRequisites(requisites.flat(), { passedCourseIds, courseAttemptStates, passedCredits, student });
    const latestCourseAttempt = latestByCourse.get(courseId);
    const latestAttemptState = latestCourseAttempt?.attempt_state ?? null;
    const previouslyAttempted = Boolean(latestCourseAttempt) && latestAttemptState !== "not_started";
    const category = previouslyAttempted && latestAttemptState !== "passed" ? "repeat" : (isElective ? "elective" : "first_time");
    const courseRate = empiricalProbabilityFor({
      stats: historicalOpportunityStats,
      bylawId: student.bylaw_id,
      courseId,
      termType: target.term_type,
      category,
    });
    const repeatRate = empiricalProbabilityFor({
      stats: historicalOpportunityStats,
      bylawId: student.bylaw_id,
      courseId,
      termType: target.term_type,
      category: "repeat",
    });
    const offeringSet = historicalData.offerings.get(courseId) ?? new Set();
    const offeredInTargetTerm = isTemplateSlot || offeringSet.size === 0 || offeringSet.has(normalized(target.term_type));
    const pair = evaluateEmpiricalForecastPair({
      studentId: Number(student.student_id),
      courseId: Number(course.id),
      eligibilityState: eligibility,
      latestAttemptState,
      previouslyAttempted,
      alreadyPassed: passedCourseIds.has(courseId),
      isElective: Boolean(isElective),
      offeredInTargetTerm,
      probability: courseRate.probability,
      repeatProbability: repeatRate.probability,
      historicalOpportunityCount: courseRate.opportunities,
      repeatOpportunityCount: repeatRate.opportunities,
    });
    if (pair) {
      lines.push({
        ...pair,
        studentId: Number(student.student_id),
        courseId: Number(course.id),
        credits: Number(course.credits),
        position: Number(slot.position),
        countsTowardRegistrationCap: isElective ? false : course.counts_toward_registration_cap,
        isElectiveCandidate: isElective,
        firstYearUndefined: oldBylaw && attempts.length === 0,
      });
    } else if (eligibility === "unresolved") {
      lines.push({ ...makeUnresolved(Number(student.student_id), Number(course.id), "prerequisite_unknown"), credits: Number(course.credits), position: Number(slot.position), countsTowardRegistrationCap: course.counts_toward_registration_cap, firstYearUndefined: oldBylaw && attempts.length === 0 });
    }
  }

  const remainingGraduationCredits = Math.max(0, Number(student.graduation_credits) - passedCredits);
  const courseCandidateCredits = lines.filter((line) => !line.isUnresolved && !line.isElectiveCandidate && line.p != null && Number(line.p) > 0)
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
    // The DB constraint intentionally keeps the public method enum to rates/simple_count.
    // source_reference identifies the specific empirical model version.
    const method = lines.some((line) => ["rates", "empirical_rates"].includes(line.method)) ? "rates" : "simple_count";
    result.set(asId(courseId), aggregateCourseForecast(lines, components, { method }));
  }
  return result;
}

export async function createForecastRun({ targetTermId, informationCutoffTermId }) {
  return transaction(async (client) => {
    const data = await loadForecastData(client, targetTermId, informationCutoffTermId);
    const { target, students, attemptsByStudent, perBylaw, historicalByBylaw, historicalOpportunityStats, courseById } = data;
    const targetCourseIds = new Set();
    for (const bylawData of perBylaw.values()) {
      for (const slot of bylawData.slots) {
        if (normalized(slot.term_type) !== normalized(target.term_type)) continue;
        if (slot.course_id != null) targetCourseIds.add(asId(slot.course_id));
        if (slot.elective_pool_id != null) {
          for (const member of bylawData.electivePools.get(asId(slot.elective_pool_id)) ?? []) {
            if (member.course_id != null) targetCourseIds.add(asId(member.course_id));
          }
        }
      }
    }

    for (const student of students) {
      const studentHistory = attemptsByStudent.get(asId(student.student_id)) ?? [];
      for (const [courseId, latest] of lastAttemptByCourse(studentHistory)) {
        if (!["passed", "not_started"].includes(latest.attempt_state) && courseById.has(courseId)
            && asId(courseById.get(courseId).bylaw_id) === asId(student.bylaw_id)) {
          targetCourseIds.add(courseId);
        }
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
      const built = buildStudentLines(student, { target, attempts: studentAttempts, bylawData, historicalData, historicalOpportunityStats, courseById, slots });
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
        "empirical-historical-rates-v1",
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
