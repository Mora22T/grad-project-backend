import { evaluateRequisites, matchCreditLimit } from "./forecastRulesEngine.utils.js";
import { getAcademicRecord } from "./student.service.js";
import { buildStudentPlan, resolvePlanningTerm } from "./studentPlan.service.js";
import { query } from "../config/db.js";
import { PREDICT_SETTINGS } from "./forecastPredict.service.js";

// Custom plan engine (doctor meeting 2026-12-07, item 13). The official sheets are for
// normal-load students; a student who is ahead of the sheet or on probation needs their
// own order. This computes it on request from the record, the student's sheet, the
// requisites and the credit cap. It stores nothing (no plan table), so it can never go
// stale and needs no approval workflow.
//
// How: starting after the term the student is registered in, each regular term takes the
// remaining sheet courses in sheet order while (1) their requisites are met by courses
// passed or planned in earlier terms, (2) the course runs in that season (its sheet
// term; a summer-sheet course may go in either), and (3) the credits stay inside the
// credit limit the student would match then. Open elective boxes (3 credits) fill what is
// left. Assumptions, returned with every plan: courses registered now are passed, CGPA
// stays where it is, no summer terms, no graduating allowance.

const RANK = { fall: 1, spring: 2, summer: 3 };

// Seasons in which each course ran, by the forecast's own rule (PREDICT_SETTINGS): at least 2 seats and 2% of its
// seats in that season, or at least 2 seats there in the last two years. Map(courseId -> Set(term_type)).
async function offeredSeasons(courseIds) {
  const out = new Map(courseIds.map((id) => [id, new Set()]));
  if (!courseIds.length) return out;
  const { rows } = await query(
    `SELECT e.course_id::int AS course_id, t.term_type, t.academic_year, count(*)::int AS seats
       FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id
      WHERE e.course_id = ANY($1::bigint[]) AND e.attempt_state <> 'active'
      GROUP BY 1, 2, 3`,
    [courseIds],
  );
  const newest = rows.reduce((m, r) => Math.max(m, r.academic_year), 0);
  const byCourse = new Map();
  for (const r of rows) byCourse.set(r.course_id, [...(byCourse.get(r.course_id) ?? []), r]);
  for (const [id, list] of byCourse) {
    const total = list.reduce((s, r) => s + r.seats, 0);
    for (const type of ["fall", "spring", "summer"]) {
      const inType = list.filter((r) => r.term_type === type).reduce((s, r) => s + r.seats, 0);
      const recent = list.filter((r) => r.term_type === type && r.academic_year >= newest - 1).reduce((s, r) => s + r.seats, 0);
      if ((inType >= PREDICT_SETTINGS.minOfferedSeats && inType / total >= PREDICT_SETTINGS.minOfferedShare) || recent >= PREDICT_SETTINGS.recentSeasonSeats)
        out.get(id).add(type);
    }
  }
  return out;
}
const ELECTIVE_BOX = 3;
const MAX_TERMS = 16;

// The regular term after this one: fall Y -> spring Y+1, spring Y or summer Y -> fall Y.
const nextRegular = (t) =>
  t.term_type === "fall"
    ? { academic_year: t.academic_year + 1, term_type: "spring" }
    : { academic_year: t.academic_year, term_type: "fall" };

const ASSUMPTIONS = [
  "courses registered now are counted as passed",
  "CGPA stays at its current value",
  "a course is planned in its sheet season or in any season where past terms show it ran",
  "a summer term is used only when it finishes the plan, with the graduating cap of the limits table, and may not be offered",
  "a category slot (for example HUMA 103) is filled by a passed course of its accepted list, each course once",
];

// The term the student is registered in (blank grades), else the planning term. `registered`
// says which: a student with no registration has not started that term, so the plan must
// start AT it, not after it.
async function currentTerm(record) {
  const current = record.terms.find((t) => t.courses.some((c) => c.attempt_state === "active"));
  if (!current) {
    const planning = await resolvePlanningTerm(null);
    return planning && { ...planning, registered: false };
  }
  const { rows } = await query(
    "SELECT id::int AS id, academic_year, term_type FROM academic_term WHERE id = $1",
    [current.term.id],
  );
  return { ...rows[0], registered: true };
}

// The regular term before this one, so that nextRegular(previousRegular(t)) is t. A summer is
// not planned (no summer terms), so the plan starts at the fall after it and needs no step back.
const previousRegular = (t) =>
  t.term_type === "fall"
    ? { academic_year: t.academic_year, term_type: "spring" }
    : t.term_type === "spring"
      ? { academic_year: t.academic_year - 1, term_type: "fall" }
      : { academic_year: t.academic_year, term_type: t.term_type };

/**
 * The term-by-term schedule. Pure apart from the `queue` it empties: terms come from the credit limits (`capFor`),
 * the requisites (`eligible`) and the seasons each course ran (`offered`).
 * - A course goes in its sheet season, or in any season where history shows it ran.
 * - Each term takes courses in sheet order while they fit the cap and their requisites are met by earlier terms.
 * - The summer before a fall is used only when it finishes the whole plan; its cap is the graduating row of the limits
 *   table and the term is flagged `if_offered`.
 * - A student not registered in `term` starts at `term` itself, not after it.
 */
export function scheduleTerms({ queue, done, doneCredits, term, startsAtTerm, regularBase, capFor, eligible, countsToCap, offered }) {
  const terms = [];
  const warnings = [];
  const seasonOk = (course, type) =>
    course.kind === "elective" || course.season == null || course.season === type || offered.get(course.course_id)?.has(type);
  // One term's picks, without changing anything: sheet order, season, credit cap, requisites met by what came before.
  const pickFor = (list, type, max) => {
    const picked = [];
    let used = 0;
    for (const course of list) {
      if (!seasonOk(course, type)) continue;
      const counted = course.kind === "elective" || countsToCap(course.course_id) ? course.credits : 0;
      if (used + counted > Number(max)) continue;
      const check = eligible(course);
      if (!check.ok) continue;
      if (check.unresolved) warnings.push({ code: "REQUISITES_UNRESOLVED", course_id: course.course_id, course_code: course.code });
      picked.push(course);
      used += counted;
    }
    return picked;
  };
  const commit = (at, max, picked, extra = {}) => {
    for (const c of picked) {
      queue.splice(queue.indexOf(c), 1);
      if (c.course_id != null) done.add(c.course_id);
      doneCredits += c.credits;
    }
    terms.push({
      ...at,
      max_credits: Number(max),
      credits: picked.reduce((s, c) => s + c.credits, 0),
      courses: picked.map(({ kind, course_id, code, title, credits }) => ({ kind, course_id, code, title, credits })),
      ...extra,
    });
  };

  let at = startsAtTerm ? previousRegular(term) : { academic_year: term.academic_year, term_type: term.term_type };
  const startsAfter = { ...at };
  const stepBack = startsAtTerm ? 1 : 0;
  let capUnknown = false;
  for (let k = 1; queue.length && k <= MAX_TERMS && !capUnknown; k += 1) {
    at = nextRegular(at);
    const regularSemesters = regularBase + k - stepBack;
    const max = capFor(at, regularSemesters, false);
    if (max == null) {
      capUnknown = true;
      warnings.push({ code: "CREDIT_LIMIT_UNKNOWN", ...at });
      break;
    }
    // Not used when the plan starts at this very fall (that summer is already over).
    if (at.term_type === "fall" && (terms.length > 0 || term.registered)) {
      const summer = { academic_year: at.academic_year, term_type: "summer" };
      const summerMax = capFor(summer, regularSemesters, true);
      const all = summerMax == null ? [] : pickFor([...queue], "summer", summerMax);
      if (all.length === queue.length) {
        commit(summer, summerMax, all, { if_offered: true });
        break;
      }
    }
    commit(at, max, pickFor([...queue], at.term_type, max));
  }
  return { terms, warnings, capUnknown, doneCredits, startsAfter };
}

export async function customPlan(studentId) {
  const record = await getAcademicRecord(studentId);
  const term = record ? await currentTerm(record) : null;
  const plan = term ? await buildStudentPlan(studentId, term) : null;
  if (!plan) return null;
  if (!plan.has_template) {
    return { has_template: false, needs_custom_plan: false, reasons: [], terms: [], projected_graduation: null };
  }

  const { bylaw, student } = plan;
  const creditsOf = (id) => Number(bylaw.courses.get(id)?.credits ?? 0);
  const countsToCap = (id) => bylaw.courses.get(id)?.counts_toward_registration_cap !== false;
  const registered = (record.terms.find((t) => t.term.id === term.id)?.courses ?? []).filter(
    (c) => c.attempt_state === "active",
  );
  const registeredIds = new Set(registered.map((c) => c.course_id));

  // Credits passed so far (as the plan counts them) and what the sheet expects by now.
  const passed = new Set(plan.passed);
  const passedCredits = [...passed].reduce((s, id) => s + creditsOf(id), 0);
  const nowKey = plan.planning_position.study_year * 10 + RANK[plan.planning_position.term_type];
  const sheetBefore = (bylaw.slots.get(student.plan_template_id) ?? []).reduce((sum, slot) => {
    if (slot.study_year * 10 + RANK[slot.term_type] >= nowKey) return sum;
    return sum + (slot.elective_pool_id != null ? ELECTIVE_BOX : creditsOf(slot.course_id));
  }, 0);
  const cgpa = record.summary.cgpa == null ? null : Number(record.summary.cgpa);
  const reasons = [];
  if (cgpa != null && cgpa < 2.0) reasons.push("probation");
  if (passedCredits > sheetBefore) reasons.push("ahead_of_plan");

  // What is left to plan. Registered courses go to the current term; the rest are queued.
  const queue = plan.items
    .filter((i) => !registeredIds.has(i.course_id))
    .map((i) => ({
      kind: "course",
      course_id: i.course_id,
      code: i.code,
      title: i.title,
      credits: Number(i.credits ?? 0),
      order: i.plan_order,
      season: i.plan_term_type === "summer" ? null : i.plan_term_type,
    }));
  const registeredExtra = registered
    .filter((c) => !plan.items.some((i) => i.course_id === c.course_id) && !passed.has(c.course_id))
    .reduce((s, c) => s + creditsOf(c.course_id), 0);
  const boxes = Math.max(0, plan.counts.open_elective_slots - Math.floor(registeredExtra / ELECTIVE_BOX));
  for (let i = 0; i < boxes; i += 1)
    queue.push({ kind: "elective", course_id: null, code: null, title: null, credits: ELECTIVE_BOX, order: 10000 + i, season: null });
  queue.sort((a, b) => a.order - b.order);

  const done = new Set([...passed, ...registeredIds]);
  let doneCredits = passedCredits + [...registeredIds].filter((id) => !passed.has(id)).reduce((s, id) => s + creditsOf(id), 0);
  const eligible = (course) => {
    if (course.kind === "elective") return { ok: true, unresolved: false };
    const result = evaluateRequisites(bylaw.requisites.get(course.course_id) ?? [], {
      passedCourseIds: new Set([...done].map(String)),
      courseAttemptStates: new Map(),
      passedCredits: doneCredits,
      student,
    });
    return { ok: result !== "not_satisfied", unresolved: result === "unresolved" };
  };

  const offered = await offeredSeasons(queue.filter((c) => c.course_id != null).map((c) => c.course_id));
  const capFor = (at, regularSemesters, graduating) =>
    matchCreditLimit({ limits: bylaw.limits, bylawCode: student.bylaw_code, termType: at.term_type, cgpa, regularSemesters, firstSemester: false, graduating }).maximum;
  const startsAtTerm = !term.registered && term.term_type !== "summer";
  const scheduled = scheduleTerms({
    queue, done, doneCredits, term, startsAtTerm, regularBase: plan.planning_position.regular,
    capFor, eligible, countsToCap, offered,
  });
  const { terms, warnings, capUnknown, startsAfter: at0 } = scheduled;
  doneCredits = scheduled.doneCredits;

  // Second graduation check: the credits. A plan that completes every slot but stays under the bylaw's total says so.
  const graduationCredits = Number(student.graduation_credits);
  const creditsShort = !queue.length && !capUnknown && doneCredits < graduationCredits ? graduationCredits - doneCredits : 0;
  if (creditsShort > 0) warnings.push({ code: "CREDITS_BELOW_GRADUATION", missing_credits: creditsShort });
  const last = queue.length || capUnknown || creditsShort > 0 ? null : terms.at(-1) ?? { ...term };
  return {
    has_template: true,
    needs_custom_plan: reasons.length > 0,
    reasons,
    credits_passed: passedCredits,
    credits_expected_by_sheet: sheetBefore,
    cgpa,
    // The term before the first planned one: the registered term, or the one before the planning term.
    starts_after: { academic_year: at0.academic_year, term_type: at0.term_type },
    credits_planned_total: doneCredits,
    registered_now: registered.map((c) => ({ course_id: c.course_id, code: bylaw.courses.get(c.course_id)?.code ?? null })),
    terms: terms.filter((t) => t.courses.length > 0),
    projected_graduation: last && { academic_year: last.academic_year, term_type: last.term_type },
    unplaced: queue.map(({ kind, course_id, code, credits }) => ({ kind, course_id, code, credits })),
    assumptions: ASSUMPTIONS,
    warnings,
  };
}
