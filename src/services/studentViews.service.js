import { query } from "../config/db.js";
import { sortAndPage } from "../utils/list.js";
import {
  buildStudentPlan,
  offeringHistory,
  resolvePlanningTerm,
} from "./studentPlan.service.js";

// The student's own planning views (dashboard, my courses, expected offerings), built on
// the shared plan (studentPlan.service.js). The student id always comes from the session.

export const MY_COURSE_SORTS = [
  "plan_order",
  "code",
  "title",
  "credits",
  "plan_status",
  "eligibility",
];
export const OFFERING_SORTS = [
  "code",
  "title",
  "credits",
  "decision_status",
];

// Students see the coordinator's decisions, never forecast numbers (AI assistant design,
// decided 2026-12-05). Implied sections are left out too: they reveal the headcount.
const FORECAST_ONLY = [
  "predicted_headcount",
  "implied_lecture_sections",
  "implied_tutorial_sections",
  "implied_lab_sections",
  "implied_sections_total",
  "method",
  "is_incomplete",
  "unresolved_pair_count",
];

function studentOffering(offering) {
  if (!offering) return offering;
  const copy = { ...offering };
  for (const key of FORECAST_ONLY) delete copy[key];
  return copy;
}

const studentItem = (item) => ({
  ...item,
  offering: studentOffering(item.offering),
});

const termRow = (term) =>
  term && {
    id: term.id,
    academic_year: term.academic_year,
    term_type: term.term_type,
  };

function componentHours(components = []) {
  const of = (type) => components.find((c) => c.component_type === type);
  return {
    lecture_hours: of("lecture")?.weekly_contact_hours ?? null,
    tutorial_hours: of("tutorial")?.weekly_contact_hours ?? null,
    lab_hours: of("lab")?.weekly_contact_hours ?? null,
    lab_kind: of("lab")?.lab_kind ?? null,
  };
}

const matches = (row, f) =>
  (!f.q ||
    `${row.code} ${row.title}`.toLowerCase().includes(f.q.toLowerCase())) &&
  (!f.plan_status || row.plan_status === f.plan_status) &&
  (!f.eligibility || row.eligibility === f.eligibility) &&
  (!f.decision_status ||
    row.offering?.decision_status === f.decision_status ||
    row.decision_status === f.decision_status) &&
  (f.expected_for_me === undefined ||
    row.expected_for_me === f.expected_for_me) &&
  (f.on_my_plan === undefined || row.on_my_plan === f.on_my_plan);

async function planFor(studentId, termId) {
  const term = await resolvePlanningTerm(termId);
  return term ? buildStudentPlan(studentId, term) : null;
}

// GET /api/student/my-courses: plan courses not yet passed.
export async function myCourses(studentId, filters) {
  const plan = await planFor(studentId, filters.academic_term_id);
  if (!plan) return null;
  const items = plan.items.map((item) => ({
    ...studentItem(item),
    ...componentHours(plan.bylaw.components.get(item.course_id)),
  }));
  const page = sortAndPage(
    items.filter((row) => matches(row, filters)),
    filters,
    MY_COURSE_SORTS,
  );
  return {
    term: termRow(plan.term),
    run: plan.run,
    planning_position: plan.planning_position,
    has_template: plan.has_template,
    source_sheet: plan.source_sheet,
    summary: plan.counts,
    credit_limit: plan.credit_limit,
    ...page,
  };
}

// One expected-offering row for a course of the student's bylaw.
function offeringRow(plan, courseId) {
  const course = plan.bylaw.courses.get(courseId);
  const planItem = plan.items.find((item) => item.course_id === courseId);
  const evaluation = planItem ?? plan.evaluate(courseId);
  const offering = plan.offerings.offeringFor(courseId);
  return {
    course_id: course.id,
    code: course.code,
    title: course.title,
    credits: course.credits,
    ...componentHours(plan.bylaw.components.get(course.id)),
    ...studentOffering(offering),
    on_my_plan: Boolean(planItem),
    plan_study_year: planItem?.plan_study_year ?? null,
    plan_term_type: planItem?.plan_term_type ?? null,
    plan_status: planItem?.plan_status ?? null,
    eligibility: evaluation.eligibility,
    blocked_by: evaluation.blocked_by,
    expected_for_me: planItem?.expected_for_me ?? false,
  };
}

// GET /api/student/expected-offerings: the term's forecast or decided courses in the
// student's bylaw, each with what it means for this student.
export async function expectedOfferings(studentId, filters) {
  const plan = await planFor(studentId, filters.academic_term_id);
  if (!plan) return null;
  const rows = [...plan.offerings.byCourse.keys()]
    .filter((id) => plan.bylaw.courses.has(id))
    .map((id) => offeringRow(plan, id));
  const page = sortAndPage(
    rows.filter((row) => matches(row, filters)),
    filters,
    OFFERING_SORTS,
  );
  return {
    term: termRow(plan.term),
    run: plan.run,
    summary: {
      course_count: rows.length,
      on_my_plan: rows.filter((r) => r.on_my_plan).length,
      expected_for_me: rows.filter((r) => r.expected_for_me).length,
      open: rows.filter((r) => r.decision_status === "open").length,
      not_open: rows.filter((r) => r.decision_status === "not_open").length,
      not_decided: rows.filter((r) => r.decision_status === "not_decided")
        .length,
    },
    ...page,
  };
}

// GET /api/student/expected-offerings/:courseId. Null for a course outside the student's
// bylaw (the route answers 404).
export async function expectedOffering(studentId, courseId, termId) {
  const plan = await planFor(studentId, termId);
  if (!plan || !plan.bylaw.courses.has(courseId)) return null;
  const row = offeringRow(plan, courseId);
  const planItem =
    plan.items.find((item) => item.course_id === courseId) ?? null;
  const evaluation = planItem ?? plan.evaluate(courseId);
  const course = plan.bylaw.courses.get(courseId);
  return {
    term: termRow(plan.term),
    run: plan.run,
    course,
    components: plan.bylaw.components.get(courseId) ?? [],
    offering: row,
    eligibility: evaluation.eligibility,
    requisite_groups: evaluation.requisite_groups,
    blocked_by: evaluation.blocked_by,
    plan: planItem && {
      plan_order: planItem.plan_order,
      plan_study_year: planItem.plan_study_year,
      plan_term_type: planItem.plan_term_type,
      plan_status: planItem.plan_status,
      attempts: planItem.attempts,
      last_attempt: planItem.last_attempt,
    },
    planning_position: plan.planning_position,
    expected_for_me: row.expected_for_me,
    reasons: [
      {
        code: "on_my_plan",
        ok: Boolean(planItem),
        detail: planItem
          ? `Year ${planItem.plan_study_year} ${planItem.plan_term_type}`
          : "Not a remaining course on your plan sheet.",
      },
      {
        code: "requisites",
        ok:
          evaluation.eligibility === "passed" ||
          evaluation.eligibility === "eligible"
            ? true
            : evaluation.eligibility === "unresolved"
              ? null
              : false,
        detail: evaluation.eligibility,
      },
      {
        code: "plan_term",
        ok: planItem ? planItem.plan_status !== "later" : null,
        detail: planItem?.plan_status ?? "not_on_plan",
      },
      {
        code: "decision",
        ok:
          row.decision_status === "open"
            ? true
            : row.decision_status === "not_open"
              ? false
              : null,
        detail: row.decision_status,
      },
    ],
    same_plan_term_courses: planItem
      ? plan.items
          .filter(
            (i) =>
              i.course_id !== courseId &&
              i.plan_study_year === planItem.plan_study_year &&
              i.plan_term_type === planItem.plan_term_type,
          )
          .map((i) => ({
            course_id: i.course_id,
            code: i.code,
            title: i.title,
            eligibility: i.eligibility,
          }))
      : [],
    offering_history: (await offeringHistory(courseId)).map((term) => ({
      term,
      had_enrollments: true,
    })),
  };
}

// GET /api/student/dashboard: record summary, plan position, the run and decisions.
export async function studentDashboard(studentId, termId) {
  const plan = await planFor(studentId, termId);
  if (!plan) return null;
  const inBylaw = [...plan.offerings.byCourse.entries()].filter(([id]) =>
    plan.bylaw.courses.has(id),
  );
  const decisions = { open: 0, not_open: 0, not_decided: 0 };
  for (const [, offering] of inBylaw)
    if (offering.decision_status in decisions)
      decisions[offering.decision_status] += 1;
  const { rows: names } = await query(
    "SELECT full_name FROM app_user WHERE student_id = $1",
    [studentId],
  );
  return {
    profile: { ...plan.record.profile, full_name: names[0]?.full_name ?? null },
    summary: plan.record.summary,
    planning_term: termRow(plan.term),
    planning_position: plan.planning_position,
    has_template: plan.has_template,
    run: plan.run,
    decision_counts: decisions,
    credit_limit: plan.credit_limit,
    expected_this_term: plan.items
      .filter((i) => i.expected_for_me)
      .map(studentItem),
    remaining_counts: plan.counts,
  };
}
