import { query } from "../config/db.js";
import { AppError } from "../utils/AppError.js";
import { getAcademicRecord } from "./student.service.js";
import { substituteSlots } from "./slotSubstitution.js";
import {
  applyStudentCreditCap,
  planningPosition,
  evaluateRequisites,
  matchCreditLimit,
} from "./forecastRulesEngine.utils.js";

// A student's position in their official plan sheet for one planning term: which plan
// courses are still to pass, whether each one's requisites are met, and what the latest
// forecast run and the coordinator's decision say about it. Shared by the student routes
// and the advisor routes. It only reads stored rows and reuses the forecast engine's
// requisite and credit-limit functions; it stores nothing.

const TERM_RANK = { fall: 1, spring: 2, summer: 3 };
// An elective box is one choice of 3 credits (BRIEF §6).
const ELECTIVE_BOX_CREDITS = 3;
const termOrderSql = (alias) =>
  `(${alias}.academic_year * 10 + CASE ${alias}.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END)`;

// The planning term: the requested one, else the one the coordinator set, else the target
// term of the newest forecast run,
// else the newest term (assumption until Backend B names the planning term, BRIEF §11).
export async function resolvePlanningTerm(termId) {
  if (termId) {
    const { rows } = await query(
      "SELECT id::int AS id, academic_year, term_type FROM academic_term WHERE id = $1",
      [termId],
    );
    if (!rows[0]) {
      throw new AppError(400, "VALIDATION_FAILED", "Unknown academic term.", [
        {
          path: "academic_term_id",
          message: "Unknown academic term.",
          code: "invalid",
        },
      ]);
    }
    return rows[0];
  }
  const { rows } = await query(
    `SELECT t.id::int AS id, t.academic_year, t.term_type
       FROM academic_term t
       LEFT JOIN LATERAL (SELECT max(created_at) AS at FROM offering_forecast f
                           WHERE f.academic_term_id = t.id) run ON true
      ORDER BY t.is_planning_term DESC, run.at DESC NULLS LAST, ${termOrderSql("t")} DESC
      LIMIT 1`,
  );
  return rows[0] ?? null;
}

// Terms the pickers offer: every term, newest first.
export async function availableTerms() {
  const { rows } = await query(
    `SELECT t.id::int AS id, t.academic_year, t.term_type FROM academic_term t
      ORDER BY ${termOrderSql("t")} DESC`,
  );
  return rows;
}

const decisionStatus = (decision, hasForecast) => {
  const flags = decision
    ? [decision.lecture_open, decision.tutorial_open, decision.lab_open].filter(
        (f) => f !== null,
      )
    : [];
  if (flags.includes(true)) return "open";
  if (flags.length) return "not_open";
  return hasForecast ? "not_decided" : "not_forecast";
};

// A stored run that was labelled as wrong (the blank-cutoff bug, fixed 2026-12-20) is never the newest run
// for students and advisors; the coordinator still sees it in the run list with its label.
export const BAD_RUN_MARK = "AFFECTED BY THE BLANK-CUTOFF BUG";

// The newest run for the term and, per course, its forecast row and decision.
export async function loadOfferings(termId) {
  const runs = await query(
    `SELECT forecast_run_id AS id, min(created_at) AS finished_at,
            min(information_cutoff_term_id)::int AS information_cutoff_term_id,
            min(source_reference) AS method_label, count(*)::int AS course_count,
            count(*) FILTER (WHERE is_incomplete)::int AS incomplete_course_count
       FROM offering_forecast WHERE academic_term_id = $1
      GROUP BY forecast_run_id
     HAVING NOT bool_or(source_reference LIKE '%' || $2 || '%')
      ORDER BY min(created_at) DESC LIMIT 1`,
    [termId, BAD_RUN_MARK],
  );
  const run = runs.rows[0]
    ? { ...runs.rows[0], academic_term_id: termId, status: "completed" }
    : null;
  const [forecasts, decisions] = await Promise.all([
    run
      ? query(
          `SELECT id::int AS offering_forecast_id, course_id::int AS course_id, method,
                  predicted_headcount, lecture_class_size, tutorial_class_size, lab_class_size,
                  implied_lecture_sections, implied_tutorial_sections, implied_lab_sections,
                  is_incomplete, unresolved_pair_count, null_cap_student_count,
                  first_year_undefined_student_count, cap_flag_unknown_student_count,
                  source_reference
             FROM offering_forecast WHERE forecast_run_id = $1`,
          [run.id],
        )
      : { rows: [] },
    query(
      `SELECT id::int AS id, course_id::int AS course_id, lecture_open, tutorial_open, lab_open,
              decision_notes, approved_by_name, approved_at
         FROM offering_decision WHERE academic_term_id = $1`,
      [termId],
    ),
  ]);
  const forecastBy = new Map(forecasts.rows.map((row) => [row.course_id, row]));
  const decisionBy = new Map(decisions.rows.map((row) => [row.course_id, row]));
  const courseIds = new Set([...forecastBy.keys(), ...decisionBy.keys()]);
  const byCourse = new Map();
  for (const courseId of courseIds)
    byCourse.set(courseId, offeringFor(courseId));
  function offeringFor(courseId) {
    const f = forecastBy.get(courseId) ?? null;
    const d = decisionBy.get(courseId) ?? null;
    const implied = f
      ? [
          f.implied_lecture_sections,
          f.implied_tutorial_sections,
          f.implied_lab_sections,
        ]
      : [];
    return {
      academic_term_id: termId,
      forecast_run_id: f ? run.id : null,
      offering_forecast_id: f?.offering_forecast_id ?? null,
      method: f?.method ?? null,
      predicted_headcount: f?.predicted_headcount ?? null,
      implied_lecture_sections: f?.implied_lecture_sections ?? null,
      implied_tutorial_sections: f?.implied_tutorial_sections ?? null,
      implied_lab_sections: f?.implied_lab_sections ?? null,
      implied_sections_total: implied.some((n) => n != null)
        ? implied.reduce((sum, n) => sum + (n ?? 0), 0)
        : null,
      is_incomplete: f?.is_incomplete ?? null,
      unresolved_pair_count: f?.unresolved_pair_count ?? null,
      decision_id: d?.id ?? null,
      decision_status: decisionStatus(d, Boolean(f)),
      lecture_open: d?.lecture_open ?? null,
      tutorial_open: d?.tutorial_open ?? null,
      lab_open: d?.lab_open ?? null,
    };
  }
  return {
    run,
    byCourse,
    offeringFor: (courseId) => byCourse.get(courseId) ?? offeringFor(courseId),
    forecastRow: (courseId) => forecastBy.get(courseId) ?? null,
    decision: (courseId) => decisionBy.get(courseId) ?? null,
  };
}

// The bylaw's courses, requisites, components, plan slots and elective pools, once per
// bylaw so a list of students reuses it.
export function bylawCache() {
  const cache = new Map();
  return (bylawId) => {
    const key = String(bylawId);
    if (!cache.has(key)) cache.set(key, loadBylaw(bylawId));
    return cache.get(key);
  };
}

async function loadBylaw(bylawId) {
  const [courses, requisites, components, slots, pools, limits, accepted] =
    await Promise.all([
      query(
        `SELECT id::int AS id, code, title, credits, counts_toward_degree, counts_in_gpa,
              counts_toward_registration_cap, source_reference
         FROM course WHERE bylaw_id = $1`,
        [bylawId],
      ),
      query(
        `SELECT r.id::int AS requisite_id, r.course_id::int AS course_id, r.group_number,
              r.requisite_type, r.required_course_id::int AS required_course_id,
              rc.code AS required_course_code, sb.level AS standing_level,
              CASE WHEN r.requisite_type = 'credits' THEN r.min_credits_passed
                   ELSE sb.min_credits_passed END AS min_credits_passed,
              sb.max_credits_passed, r.placement_id::int AS placement_id,
              pl.code AS placement_code, r.source_reference
         FROM requisite r
         JOIN course c ON c.id = r.course_id
         LEFT JOIN course rc ON rc.id = r.required_course_id
         LEFT JOIN standing_band sb ON sb.id = r.standing_band_id
         LEFT JOIN placement pl ON pl.id = r.placement_id
        WHERE c.bylaw_id = $1
        ORDER BY r.course_id, r.group_number, r.id`,
        [bylawId],
      ),
      query(
        `SELECT cc.course_id::int AS course_id, cc.component_type, cc.weekly_contact_hours,
              cc.lab_kind
         FROM course_component cc JOIN course c ON c.id = cc.course_id
        WHERE c.bylaw_id = $1 ORDER BY cc.course_id, cc.component_type`,
        [bylawId],
      ),
      query(
        `SELECT ps.plan_template_id::int AS plan_template_id, pt.source_sheet, ps.study_year,
              ps.term_type, ps.position, ps.course_id::int AS course_id,
              ps.elective_pool_id::int AS elective_pool_id
         FROM plan_slot ps JOIN plan_template pt ON pt.id = ps.plan_template_id
        WHERE pt.bylaw_id = $1
        ORDER BY ps.plan_template_id, ps.study_year,
                 CASE ps.term_type WHEN 'fall' THEN 1 WHEN 'spring' THEN 2 ELSE 3 END,
                 ps.position`,
        [bylawId],
      ),
      query(
        `SELECT ep.id::int AS elective_pool_id, ep.name, ep.choose_count,
              epc.course_id::int AS course_id
         FROM elective_pool ep
         LEFT JOIN elective_pool_course epc ON epc.elective_pool_id = ep.id
        WHERE ep.bylaw_id = $1`,
        [bylawId],
      ),
      query(
        `SELECT id::int AS id, term_type, population, min_cgpa, max_cgpa, min_cgpa_inclusive,
              max_cgpa_inclusive, max_credits, min_credits, priority, source_reference
         FROM credit_limit WHERE bylaw_id = $1 ORDER BY priority`,
        [bylawId],
      ),
      query(
        `SELECT sac.slot_course_id::int AS slot_course_id, sac.accepted_course_id::int AS accepted_course_id,
                ac.code AS accepted_code
           FROM slot_accepted_course sac
           JOIN course sc ON sc.id = sac.slot_course_id
           JOIN course ac ON ac.id = sac.accepted_course_id
          WHERE sc.bylaw_id = $1 ORDER BY sac.slot_course_id, sac.position`,
        [bylawId],
      ),
    ]);
  const group = (rows, key) => {
    const map = new Map();
    for (const row of rows) {
      if (!map.has(row[key])) map.set(row[key], []);
      map.get(row[key]).push(row);
    }
    return map;
  };
  return {
    courses: new Map(courses.rows.map((row) => [row.id, row])),
    requisites: group(requisites.rows, "course_id"),
    components: group(components.rows, "course_id"),
    slots: group(slots.rows, "plan_template_id"),
    pools: group(pools.rows, "elective_pool_id"),
    limits: limits.rows,
    accepted: group(accepted.rows, "slot_course_id"),
  };
}

// The student row with the plan sheet matched on bylaw, track, English and math path.
// Every student gets a sheet (doctor meeting, 2026-12-07): no track means the General sheets, which are the four
// base plans until Year 3 Fall; no English or math evidence means the standard path (assumption: the student was
// exempt or transferred past the first course). Same rule as db/queries/forecast_students.sql.
export async function loadStudent(studentId) {
  const { rows } = await query(
    `SELECT s.id::int AS id, s.university_id, s.bylaw_id::int AS bylaw_id, b.code AS bylaw_code,
            b.graduation_credits, pt.id::int AS plan_template_id, pt.source_sheet
       FROM student s
       JOIN bylaw b ON b.id = s.bylaw_id
       LEFT JOIN track gt ON gt.program_id = s.program_id AND gt.code = 'general'
       LEFT JOIN plan_template pt ON pt.bylaw_id = s.bylaw_id AND pt.track_id = COALESCE(s.track_id, gt.id)
            AND pt.english_path = COALESCE(s.english_path, 'english_1')
            AND pt.math_path = COALESCE(s.math_path, 'calculus_1')
      WHERE s.id = $1`,
    [studentId],
  );
  return rows[0] ?? null;
}

// Calendar order inside a year is spring, summer, fall (plan sheets use fall, spring, summer).
const CALENDAR = { spring: 1, summer: 2, fall: 3 };
const termRank = (year, type) => Number(year) * 10 + (CALENDAR[type] ?? 9);

const ELIGIBILITY = {
  satisfied: "eligible",
  not_satisfied: "not_eligible",
  unresolved: "unresolved",
};
const met = (result) =>
  result === "satisfied" ? true : result === "not_satisfied" ? false : null;

// Builds the student's plan view for the term. `getBylaw` comes from bylawCache().
export async function buildStudentPlan(
  studentId,
  term,
  { getBylaw, offerings } = {},
) {
  const student = await loadStudent(studentId);
  if (!student) return null;
  const record = await getAcademicRecord(studentId);
  const bylaw = await (getBylaw ?? bylawCache())(student.bylaw_id);
  offerings ??= await loadOfferings(term.id);

  // Attempts the plan may read: every term before the planning term.
  const planningRank = termRank(term.academic_year, term.term_type);
  const attempts = record.terms
    .filter(
      (t) => termRank(t.term.academic_year, t.term.term_type) < planningRank,
    )
    .flatMap((t) =>
      t.courses.map((c) => ({
        ...c,
        academic_term_id: t.term.id,
        academic_year: t.term.academic_year,
        term_type: t.term.term_type,
      })),
    );
  const passed = new Set(
    attempts
      .filter((a) => a.attempt_state === "passed")
      .map((a) => a.course_id),
  );
  const latest = new Map();
  for (const a of attempts) latest.set(a.course_id, a);
  const passedCredits = [...passed].reduce(
    (sum, id) =>
      sum +
      Number(
        bylaw.courses.get(id)?.credits ??
          attempts.find((a) => a.course_id === id)?.credits ??
          0,
      ),
    0,
  );
  const context = {
    passedCourseIds: new Set([...passed].map(String)),
    courseAttemptStates: new Map(
      [...latest].map(([id, a]) => [String(id), a.attempt_state]),
    ),
    passedCredits,
    student,
  };
  const position = planningPosition(attempts, term);

  function evaluate(courseId) {
    const reqs = bylaw.requisites.get(courseId) ?? [];
    const groups = new Map();
    for (const r of reqs) {
      if (!groups.has(r.group_number)) groups.set(r.group_number, []);
      groups.get(r.group_number).push(r);
    }
    const requisite_groups = [...groups].map(([number, rows]) => {
      const requirements = rows.map((r) => ({
        requisite_id: r.requisite_id,
        requisite_type: r.requisite_type,
        required_course_id: r.required_course_id,
        required_course_code: r.required_course_code,
        standing_level: r.standing_level,
        min_credits_passed: r.min_credits_passed,
        placement_code: r.placement_code,
        source_reference: r.source_reference,
        met: met(evaluateRequisites([{ ...r, group_number: 1 }], context)),
      }));
      return {
        group_number: number,
        satisfied: met(evaluateRequisites(rows, context)),
        requirements,
      };
    });
    const result = passed.has(courseId)
      ? "passed"
      : ELIGIBILITY[evaluateRequisites(reqs, context)];
    const blocked_by =
      result === "not_eligible"
        ? requisite_groups
            .flatMap((g) => g.requirements)
            .filter((r) => r.met === false && r.required_course_id != null)
            .map((r) => ({
              course_id: r.required_course_id,
              code: r.required_course_code,
            }))
            .filter(
              (r, i, all) =>
                all.findIndex((x) => x.course_id === r.course_id) === i,
            )
        : [];
    return { eligibility: result, requisite_groups, blocked_by };
  }

  const attemptsOf = (courseId) =>
    attempts.filter((a) => a.course_id === courseId);
  const planStatus = (slot) => {
    const slotKey = slot.study_year * 10 + TERM_RANK[slot.term_type];
    const nowKey = position.study_year * 10 + TERM_RANK[position.term_type];
    return slotKey < nowKey
      ? "behind"
      : slotKey === nowKey
        ? "this_term"
        : "later";
  };

  const slots = student.plan_template_id
    ? (bylaw.slots.get(student.plan_template_id) ?? [])
    : [];
  // Category slots (HUMA 103 ...) filled by another passed course of their list.
  const covered = substituteSlots(
    slots.filter((s) => s.elective_pool_id == null && s.course_id != null).map((s) => s.course_id),
    passed,
    bylaw.accepted,
  );
  const seen = new Set();
  const items = [];
  let openElectiveSlots = 0;
  let openElectiveCreditsNow = 0;
  slots.forEach((slot, index) => {
    if (slot.elective_pool_id != null) {
      const members = (bylaw.pools.get(slot.elective_pool_id) ?? []).filter(
        (m) => m.course_id != null,
      );
      const choose = Number(
        members[0]?.choose_count ??
          bylaw.pools.get(slot.elective_pool_id)?.[0]?.choose_count ??
          1,
      );
      const done =
        members.filter((m) => passed.has(m.course_id)).length >= choose;
      if (!done) {
        openElectiveSlots += 1;
        if (planStatus(slot) !== "later")
          openElectiveCreditsNow += ELECTIVE_BOX_CREDITS;
      }
      return;
    }
    if (
      slot.course_id == null ||
      passed.has(slot.course_id) ||
      covered.has(slot.course_id) ||
      seen.has(slot.course_id)
    )
      return;
    seen.add(slot.course_id);
    const course = bylaw.courses.get(slot.course_id);
    if (!course) return;
    const tried = attemptsOf(course.id);
    const last = tried.at(-1);
    const evaluation = evaluate(course.id);
    const status = planStatus(slot);
    const offering = offerings.offeringFor(course.id);
    const now = status !== "later";
    items.push({
      course_id: course.id,
      code: course.code,
      title: course.title,
      credits: course.credits,
      counts_toward_degree: course.counts_toward_degree,
      plan_order: index + 1,
      plan_study_year: slot.study_year,
      plan_term_type: slot.term_type,
      plan_status: status,
      attempts: tried.length,
      last_attempt: last
        ? {
            academic_term_id: last.academic_term_id,
            academic_year: last.academic_year,
            term_type: last.term_type,
            attempt_state: last.attempt_state,
            letter: last.letter,
          }
        : null,
      ...evaluation,
      projection:
        evaluation.eligibility === "unresolved"
          ? "unresolved"
          : now && evaluation.eligibility === "eligible"
            ? "expected"
            : "later",
      expected_for_me:
        now &&
        evaluation.eligibility === "eligible" &&
        offering.decision_status !== "not_open",
      offering,
    });
  });

  const count = (keep) => items.filter(keep).length;
  const remainingNowCredits =
    items
      .filter((i) => i.plan_status !== "later")
      .reduce((s, i) => s + Number(i.credits ?? 0), 0) + openElectiveCreditsNow;
  const remainingGraduation = Math.max(
    0,
    Number(student.graduation_credits) - passedCredits,
  );
  const graduating =
    remainingGraduation > 0 && remainingGraduation <= remainingNowCredits;
  const cgpa = record.summary.cgpa == null ? null : Number(record.summary.cgpa);
  const cap = matchCreditLimit({
    limits: bylaw.limits,
    bylawCode: student.bylaw_code,
    termType: term.term_type,
    cgpa,
    regularSemesters: position.regular,
    firstSemester: attempts.length === 0,
    graduating,
  });
  const { regular: _regular, ...planning_position } = position;

  return {
    student,
    record,
    term,
    run: offerings.run,
    planning_position,
    has_template: Boolean(student.plan_template_id),
    source_sheet: student.source_sheet ?? null,
    items,
    counts: {
      remaining: items.length,
      remaining_credits: items.reduce((s, i) => s + Number(i.credits ?? 0), 0),
      open_elective_slots: openElectiveSlots,
      eligible: count((i) => i.eligibility === "eligible"),
      unresolved: count((i) => i.eligibility === "unresolved"),
      not_eligible: count((i) => i.eligibility === "not_eligible"),
      behind: count((i) => i.plan_status === "behind"),
      this_term: count((i) => i.plan_status === "this_term"),
      later: count((i) => i.plan_status === "later"),
      expected_for_me: count((i) => i.expected_for_me),
    },
    credit_limit: {
      academic_term_id: term.id,
      term_type: term.term_type,
      cgpa: record.summary.cgpa,
      graduating: cap.graduating,
      matched_row: cap.row
        ? {
            id: cap.row.id,
            population: cap.row.population,
            max_credits: cap.row.max_credits,
            min_credits: cap.row.min_credits,
            source_reference: cap.row.source_reference,
          }
        : null,
      max_credits: cap.maximum,
      min_credits: cap.row?.min_credits ?? null,
    },
    evaluate,
    covered,
    bylaw,
    offerings,
    passed,
    attemptsOf,
  };
}

// What-if for a credit load above or below the student's normal cap (AI assistant
// contract, tool `whatIf`). It adds no rule: it reads the bylaw's credit_limit rows for
// the term's season and reuses the engine's cap walk. `above_normal` takes the highest
// stated maximum, `below_normal` the lowest. The row's own conditions (population, CGPA
// band, source) say who may use it; `within_current_cap` says whether the student's
// matched cap already allows that load. Courses walked: this term's expected courses, in
// plan order, as the forecast walks them.
export const WHAT_IF_LOADS = ["above_normal", "below_normal"];

export function whatIfLoad(plan, load) {
  if (!WHAT_IF_LOADS.includes(load)) throw new TypeError(`Unknown load: ${load}`);
  const season = plan.term.term_type === "summer" ? "summer" : "fall_spring";
  const rows = plan.bylaw.limits.filter(
    (row) =>
      row.term_type === season &&
      row.max_credits != null &&
      row.population !== "graduating",
  );
  const higher = (a, b) => Number(a.max_credits) > Number(b.max_credits);
  const pick = rows.reduce(
    (best, row) =>
      !best || (load === "above_normal" ? higher(row, best) : higher(best, row))
        ? row
        : best,
    null,
  );
  const scenarioMax = pick ? Number(pick.max_credits) : null;
  const normalMax =
    plan.credit_limit.max_credits == null
      ? null
      : Number(plan.credit_limit.max_credits);
  const minCredits =
    plan.credit_limit.min_credits == null
      ? null
      : Number(plan.credit_limit.min_credits);

  const expected = plan.items.filter((item) => item.expected_for_me);
  const walked = applyStudentCreditCap(
    expected.map((item) => ({
      courseId: item.course_id,
      position: item.plan_order,
      credits: item.credits,
      p: 1,
      countsTowardRegistrationCap:
        plan.bylaw.courses.get(item.course_id)?.counts_toward_registration_cap ??
        null,
    })),
    { maximum: scenarioMax, termType: plan.term.term_type },
  );
  const course = (id) => {
    const item = expected.find((i) => i.course_id === id);
    return { course_id: id, code: item.code, credits: item.credits };
  };
  const pickIds = (keep) => walked.filter(keep).map((row) => course(row.courseId));

  return {
    load,
    term_type: plan.term.term_type,
    graduating: plan.credit_limit.graduating,
    normal_max_credits: normalMax,
    scenario: pick && {
      credit_limit_id: pick.id,
      population: pick.population,
      min_cgpa: pick.min_cgpa,
      max_cgpa: pick.max_cgpa,
      max_credits: scenarioMax,
      source_reference: pick.source_reference,
    },
    // Null when either cap is unknown; a null is never read as allowed.
    within_current_cap:
      scenarioMax == null || normalMax == null
        ? null
        : load === "below_normal" || scenarioMax <= normalMax,
    meets_minimum:
      scenarioMax == null || minCredits == null ? null : scenarioMax >= minCredits,
    fits: pickIds((row) => !row.trimmedByCap && !row.capFlagUnknown),
    moved_later: pickIds((row) => row.trimmedByCap),
    cap_flag_unknown: pickIds((row) => row.capFlagUnknown),
  };
}

// The terms where the course had any enrollment, newest first (offering history).
export async function offeringHistory(courseId) {
  const { rows } = await query(
    `SELECT DISTINCT t.id::int AS id, t.academic_year, t.term_type, ${termOrderSql("t")} AS term_order
       FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id
      WHERE e.course_id = $1 ORDER BY term_order DESC`,
    [courseId],
  );
  return rows.map(({ term_order: _o, ...term }) => term);
}

// Flags shown to advisors: low_cgpa, unresolved_attempt, failed_outstanding, no_template,
// null_credit_cap.
export function studentFlags(plan) {
  const flags = [];
  const { summary } = plan.record;
  if (summary.cgpa != null && Number(summary.cgpa) < 2) flags.push("low_cgpa");
  if (summary.unresolved_count > 0) flags.push("unresolved_attempt");
  const failedNow = new Set();
  for (const t of plan.record.terms)
    for (const c of t.courses) {
      if (c.attempt_state === "failed") failedNow.add(c.course_id);
      if (c.attempt_state === "passed") failedNow.delete(c.course_id);
    }
  if (failedNow.size) flags.push("failed_outstanding");
  if (!plan.has_template) flags.push("no_template");
  if (plan.credit_limit.max_credits == null) flags.push("null_credit_cap");
  return flags;
}
