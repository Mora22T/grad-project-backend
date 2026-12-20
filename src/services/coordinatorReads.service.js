import { latestStarterOrder } from "./forecastIntake.service.js";
import { query } from "../config/db.js";
import { allBylawRows, getBylaw } from "./adminBylaws.service.js";
import { listCreditLimits } from "./adminCreditLimits.service.js";
import { getGradeScale } from "./adminGradeScales.service.js";
import { loadAll, toTemplateRow } from "./adminStudyPlans.service.js";
import { getCourse } from "./adminCourses.service.js";
import { allTerms } from "./adminTerms.service.js";
import { recordAudit } from "./audit.service.js";
import { resolvePlanningTerm } from "./studentPlan.service.js";
import { AppError } from "../utils/AppError.js";
import { transaction } from "../utils/transaction.js";
import { sortAndPage } from "../utils/list.js";

// Read-only coordinator views over data the admin pages already read (terms, bylaws,
// credit limits, grade scales, study plans, the audit log). No tables and no writes.
// Shapes follow docs/api-contract.md "Proposed coordinator reads". A value with no source
// in the database is null, never filled in.

// GET /api/coordinator/terms: the term picker, newest first. is_finalised: the term has
// results and no blank-grade (active) attempts, so it is a safe information cutoff.
// default_cutoff_term_id: the newest finalised term before the planning term.
export async function coordinatorTerms() {
  const [terms, runs, finalised, planning] = await Promise.all([
    allTerms(),
    query(
      `SELECT DISTINCT ON (academic_term_id) academic_term_id::int AS term_id,
              forecast_run_id::text AS run_id
         FROM offering_forecast ORDER BY academic_term_id, created_at DESC`,
    ),
    query(
      `SELECT academic_term_id::int AS term_id FROM enrollment
        GROUP BY academic_term_id
       HAVING count(*) FILTER (WHERE attempt_state = 'active') = 0`,
    ),
    resolvePlanningTerm(),
  ]);
  const runCounts = await query(
    `SELECT academic_term_id::int AS term_id, count(DISTINCT forecast_run_id)::int AS n
       FROM offering_forecast GROUP BY academic_term_id`,
  );
  const runCount = new Map(runCounts.rows.map((r) => [r.term_id, r.n]));
  const latestRun = new Map(runs.rows.map((r) => [r.term_id, r.run_id]));
  const done = new Set(finalised.rows.map((r) => r.term_id));
  const { rows: flagged } = await query(
    "SELECT id::int AS id FROM academic_term WHERE is_planning_term",
  );
  const planningId = planning?.id ?? null;
  const planningTerm = terms.find((t) => t.id === planningId);
  const cutoff = planningTerm
    ? terms
        .filter((t) => t.chronological < planningTerm.chronological && done.has(t.id))
        .sort((a, b) => b.chronological - a.chronological)[0]
    : null;
  const items = terms
    .sort((a, b) => b.chronological - a.chronological)
    .map((t) => ({
      id: t.id,
      academic_year: t.academic_year,
      term_type: t.term_type,
      status: t.status,
      starts_on: t.starts_on,
      ends_on: t.ends_on,
      registration_locked: t.registration_locked,
      is_planning_term: t.id === planningId,
      is_finalised: done.has(t.id),
      run_count: runCount.get(t.id) ?? 0,
      latest_completed_run_id: latestRun.get(t.id) ?? null,
      decision_count: t.decision_count,
    }));
  // Where the registration data stops: nobody in it started later. A run for a later term needs expected intake.
  const newest = await latestStarterOrder({ query });
  return {
    items,
    total: items.length,
    latest_starter_term: newest == null ? null : { academic_year: Math.floor(newest / 10), term_type: ({ 1: "spring", 2: "summer", 3: "fall" })[newest % 10] },
    planning_term_id: planningId,
    planning_term_is_set: flagged.length > 0,
    default_cutoff_term_id: cutoff?.id ?? null,
  };
}

// PUT /api/coordinator/planning-term: the coordinator picks the planning term. One term
// holds the flag at a time. Audited with the term it replaced.
export async function setPlanningTerm(req, termId) {
  return transaction(async (client) => {
    const {
      rows: [term],
    } = await client.query(
      "SELECT id::int AS id, academic_year, term_type FROM academic_term WHERE id = $1",
      [termId],
    );
    if (!term) throw new AppError(404, "NOT_FOUND", "Term not found.");
    const {
      rows: [before],
    } = await client.query(
      "SELECT id::int AS id, academic_year, term_type FROM academic_term WHERE is_planning_term",
    );
    if (before?.id === term.id) return { planning_term_id: term.id, unchanged: true };
    await client.query("UPDATE academic_term SET is_planning_term = false WHERE is_planning_term");
    await client.query("UPDATE academic_term SET is_planning_term = true WHERE id = $1", [term.id]);
    const name = (t) => (t ? `${t.term_type} ${t.academic_year}` : null);
    await recordAudit(
      client,
      req,
      "planning_term.set",
      { type: "academic_term", id: term.id, label: name(term) },
      `Planning term set to ${name(term)}.`,
      { details: { planning_term: { from: name(before), to: name(term) } } },
    );
    return { planning_term_id: term.id, unchanged: false };
  });
}

// GET /api/courses/:courseId/rules: the stored requisite groups of one course (same
// group number = AND, different groups = OR), as the rule reference page reads them.
export async function courseRules(courseId) {
  const course = await getCourse(courseId);
  if (!course) throw new AppError(404, "NOT_FOUND", "Course not found.");
  return {
    course_id: course.id,
    course: {
      id: course.id,
      code: course.code,
      title: course.title,
      credits: course.credits,
      bylaw_id: course.bylaw_id,
      bylaw_code: course.bylaw_code,
    },
    groups: course.requisite_groups.map((g) => ({
      group_number: g.group_number,
      requisites: g.items.map((r) => ({
        id: r.id,
        requisite_type: r.requisite_type,
        min_credits_passed: r.min_credits_passed,
        required_course: r.required_course,
        standing_band: r.standing_band,
        placement: r.placement,
        source_reference: r.source_reference,
      })),
    })),
  };
}

const COMPARED_FIELDS = [
  "graduation_credits",
  "pass_percentage",
  "final_exam_min_percentage",
  "training_credits_excluded_from_gpa",
];

// The class_size table as the reference page shows it: defaults, and how many courses override.
async function classSizes() {
  const { rows } = await query(
    `SELECT component, size, is_provisional, source_reference FROM class_size
      WHERE course_id IS NULL ORDER BY id`,
  );
  const {
    rows: [o],
  } = await query("SELECT count(*)::int AS n FROM class_size WHERE course_id IS NOT NULL");
  return { defaults: rows, override_count: o.n };
}

// GET /api/coordinator/bylaw-reference: both bylaws' stored rules side by side.
export async function bylawReference() {
  const rows = await allBylawRows();
  const [requisites, bylaws] = await Promise.all([
    query(
      `SELECT c.bylaw_id::int AS bylaw_id, count(*)::int AS n
         FROM requisite r JOIN course c ON c.id = r.course_id GROUP BY c.bylaw_id`,
    ),
    Promise.all(
      rows.map(async (row) => {
        const [detail, limits, scale] = await Promise.all([
          getBylaw(row.id),
          listCreditLimits({
            bylaw_id: row.id,
            sort: "priority",
            page: 1,
            page_size: 100,
          }),
          row.counts.grade_scale_id
            ? getGradeScale(row.counts.grade_scale_id)
            : null,
        ]);
        const { counts, ...bylaw } = detail;
        return {
          ...bylaw,
          ...counts,
          credit_limits: limits.items,
          grade_scale: scale,
          rule_count: limits.total,
        };
      }),
    ),
  ]);
  const requisiteCount = new Map(requisites.rows.map((r) => [r.bylaw_id, r.n]));
  const withCounts = bylaws.map((b) => ({
    ...b,
    requisite_count: requisiteCount.get(b.id) ?? 0,
  }));
  const old = withCounts.find((b) => b.code === "old_cs");
  const current = withCounts.find((b) => b.code === "bylaw_2025");
  return {
    bylaws: withCounts,
    class_sizes: await classSizes(),
    comparison: COMPARED_FIELDS.map((parameter) => ({
      parameter,
      old_cs: old?.[parameter] ?? null,
      bylaw_2025: current?.[parameter] ?? null,
      old_cs_source: old?.source_reference ?? null,
      bylaw_2025_source: current?.source_reference ?? null,
    })),
  };
}

// The advisor rules panel (item 5, doctor 2026-12-07): the stored rules both bylaws
// carry (credit limits, standing bands, grade scale, comparison) plus the courses that
// need a number of passed credits (senior project, internships, 2025 training). Read only.
export async function advisorRules() {
  const { bylaws, comparison } = await bylawReference();
  const { rows } = await query(
    `SELECT c.id::int AS course_id, c.code, c.title, b.code AS bylaw_code,
            r.min_credits_passed, r.source_reference
       FROM requisite r
       JOIN course c ON c.id = r.course_id
       JOIN bylaw b ON b.id = c.bylaw_id
      WHERE r.requisite_type = 'credits'
      ORDER BY b.code, c.code`,
  );
  return { bylaws, comparison, credit_requirements: rows };
}

// One plan_slot as the coordinator sheet shows it.
function toBaselineSlot(slot, pools) {
  const pool = pools.find((p) => p.id === slot.elective_pool_id) ?? null;
  return {
    id: slot.id,
    study_year: slot.study_year,
    term_type: slot.term_type,
    position: slot.position,
    course_id: slot.course_id,
    elective_pool_id: slot.elective_pool_id,
    source_reference: slot.source_reference,
    course: slot.course_id
      ? {
          code: slot.course_code,
          title: slot.course_title,
          credits: slot.course_credits,
        }
      : null,
    elective_pool: pool
      ? {
          name: pool.name,
          choose_count: pool.choose_count,
          courses: pool.courses.map(({ code, title, credits }) => ({
            code,
            title,
            credits,
          })),
        }
      : null,
  };
}

// One plan_template as a baseline row: the admin row renamed for the coordinator screen.
// Student counts need track and path inference (not loaded yet), so they are null.
function toBaselineRow(template, data) {
  const row = toTemplateRow(template, data);
  const slots = data.slots.filter((s) => s.plan_template_id === template.id);
  return {
    id: row.id,
    bylaw_id: row.bylaw_id,
    program_id: row.program_id,
    track_id: row.track_id,
    english_path: row.english_path,
    math_path: row.math_path,
    source_sheet: row.source_sheet,
    source_reference: row.source_reference,
    bylaw_code: row.bylaw_code,
    program_code: row.program_code,
    track_code: row.track_code,
    track_name: row.track_name,
    slot_count: row.slot_count,
    elective_slot_count: row.pool_slot_count,
    total_credits: row.credits_unknown_slot_count ? null : row.credits_total,
    term_types_used: [...new Set(slots.map((s) => s.term_type))],
    matched_student_count: null,
    unreadable_regions: [],
    status: row.status === "has_gaps" ? "partial" : "complete",
    data_gap_ids: row.data_gap_ids,
  };
}

// GET /api/coordinator/study-plan-baseline: every official plan sheet.
export async function studyPlanBaseline() {
  const data = await loadAll();
  const items = data.templates.map((t) => toBaselineRow(t, data));
  const gapIds = new Set(items.flatMap((i) => i.data_gap_ids));
  return {
    items,
    total: items.length,
    templates_2025: items.filter((i) => i.bylaw_code === "bylaw_2025"),
    students_without_template: null,
    students_2025_without_sheet: null,
    data_gaps: data.gaps.filter((g) => gapIds.has(g.id)),
  };
}

// GET /api/coordinator/study-plan-baseline/:templateId: one sheet and its slots, or null.
export async function studyPlanBaselineTemplate(id) {
  const data = await loadAll();
  const template = data.templates.find((t) => t.id === id);
  if (!template) return null;
  const order = { fall: 1, spring: 2, summer: 3 };
  const slots = data.slots
    .filter((s) => s.plan_template_id === id)
    .sort(
      (a, b) =>
        a.study_year - b.study_year ||
        order[a.term_type] - order[b.term_type] ||
        a.position - b.position,
    )
    .map((s) => toBaselineSlot(s, data.pools));
  return { ...toBaselineRow(template, data), slots };
}

export const HISTORY_SORT_FIELDS = [
  "occurred_at",
  "course_code",
  "actor_name",
  "action",
];
const FLAG_FIELDS = [
  "lecture_open",
  "tutorial_open",
  "lab_open",
  "decision_notes",
];

// GET /api/coordinator/decision-history: one row per offering_decision.saved audit event.
// The audit entry stores only what changed, so each decision's events are replayed in
// order from an empty decision to get the values after every save.
export async function decisionHistory(filters) {
  const { rows } = await query(
    `SELECT e.id::int AS id, e.occurred_at, e.actor_name, e.details,
            d.id::int AS decision_id, d.academic_term_id::int AS academic_term_id,
            d.course_id::int AS course_id, c.code AS course_code, c.title AS course_title,
            b.code AS bylaw_code, t.term_type, t.academic_year
       FROM audit_event e
       JOIN offering_decision d ON d.id::text = e.entity_id
       JOIN course c ON c.id = d.course_id
       JOIN bylaw b ON b.id = c.bylaw_id
       JOIN academic_term t ON t.id = d.academic_term_id
      WHERE e.action = 'offering_decision.saved' AND e.entity_type = 'offering_decision'
      ORDER BY e.occurred_at, e.id`,
  );
  const state = new Map();
  const events = rows.map(({ details, ...event }) => {
    const before = state.get(event.decision_id);
    const after = {
      ...(before ?? Object.fromEntries(FLAG_FIELDS.map((f) => [f, null]))),
    };
    for (const [field, change] of Object.entries(details?.changes ?? {})) {
      if (FLAG_FIELDS.includes(field)) after[field] = change.to;
    }
    state.set(event.decision_id, after);
    return {
      ...event,
      occurred_at: event.occurred_at.toISOString(),
      action: before ? "updated" : "created",
      ...after,
    };
  });

  const text = (filters.q ?? "").toLowerCase();
  const matches = events.filter(
    (e) =>
      (filters.termId === undefined || e.academic_term_id === filters.termId) &&
      (filters.course_id === undefined || e.course_id === filters.course_id) &&
      (!filters.action || e.action === filters.action) &&
      (!filters.actor_name || e.actor_name === filters.actor_name) &&
      (!filters.bylaw_code || e.bylaw_code === filters.bylaw_code) &&
      (!text ||
        [e.course_code, e.course_title, e.decision_notes, e.actor_name].some(
          (v) => v?.toLowerCase().includes(text),
        )),
  );
  // Newest first before sorting, so rows that tie on the sort field stay newest first.
  matches.reverse();
  const scoped =
    filters.termId === undefined
      ? events
      : events.filter((e) => e.academic_term_id === filters.termId);
  return {
    ...sortAndPage(matches, filters, HISTORY_SORT_FIELDS),
    approvers: [
      ...new Set(scoped.map((e) => e.actor_name).filter(Boolean)),
    ].sort(),
  };
}
