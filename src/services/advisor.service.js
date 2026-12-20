import { query } from "../config/db.js";
import { expectedGraduation } from "./expectedGraduation.service.js";
import { customPlan } from "./customPlan.service.js";
import { checkAddDrop } from "./addDropCheck.service.js";
import { studentPlanProgress } from "./studentPlanProgress.service.js";
import { AppError } from "../utils/AppError.js";
import { sortAndPage } from "../utils/list.js";
import { getForecastCourseDetail } from "./forecastRunReads.service.js";
import {
  availableTerms,
  buildStudentPlan,
  bylawCache,
  loadOfferings,
  resolvePlanningTerm,
  studentFlags,
} from "./studentPlan.service.js";

// Advisor views, read only (Omar, 2026-11-29). An advisor sees only the students assigned
// to them (advisor_assignment); any other student is 403. Course-level offering data has
// no student identities except the advisor's own students.

export const STUDENT_SORTS = [
  "university_id",
  "full_name",
  "cohort_year",
  "bylaw_code",
  "credits_passed",
  "progress_percent",
  "cgpa",
];
export const OFFERING_SORTS = [
  "code",
  "title",
  "bylaw_code",
  "predicted_headcount",
  "unresolved_pair_count",
  "advisee_count",
];

const forbidden = () =>
  new AppError(403, "FORBIDDEN", "This student is not assigned to you.");

async function assignedStudents(advisorId) {
  const { rows } = await query(
    `SELECT a.student_id::int AS id, u.full_name
       FROM advisor_assignment a
       JOIN student s ON s.id = a.student_id AND s.status = 'active'
       LEFT JOIN app_user u ON u.student_id = a.student_id
      WHERE a.advisor_user_id = $1 ORDER BY a.student_id`,
    [advisorId],
  );
  return rows;
}

export async function assertAssigned(advisorId, studentId) {
  const { rows } = await query(
    `SELECT u.full_name, s.status FROM advisor_assignment a
       JOIN student s ON s.id = a.student_id
       LEFT JOIN app_user u ON u.student_id = a.student_id
      WHERE a.advisor_user_id = $1 AND a.student_id = $2`,
    [advisorId, studentId],
  );
  if (!rows.length) throw forbidden();
  return rows[0];
}

async function termOrThrow(termId) {
  const term = await resolvePlanningTerm(termId);
  if (!term)
    throw new AppError(404, "NOT_FOUND", "There is no academic term yet.");
  return term;
}

const termRow = (term) =>
  term && {
    id: term.id,
    academic_year: term.academic_year,
    term_type: term.term_type,
  };

// Every assigned student's plan for the term, sharing bylaw data and the term's offerings.
async function rosterPlans(advisorId, term) {
  const students = await assignedStudents(advisorId);
  const getBylaw = bylawCache();
  const offerings = await loadOfferings(term.id);
  const plans = [];
  // A few plans at a time: one at a time waits on the database for every student.
  for (let i = 0; i < students.length; i += 6) {
    const batch = await Promise.all(
      students.slice(i, i + 6).map(async (student) => {
        const plan = await buildStudentPlan(student.id, term, {
          getBylaw,
          offerings,
        });
        return plan && { ...plan, full_name: student.full_name };
      }),
    );
    plans.push(...batch.filter(Boolean));
  }
  return { plans, offerings };
}

function studentRow(plan) {
  const { profile, summary } = plan.record;
  return {
    id: plan.student.id,
    university_id: profile.university_id,
    full_name: plan.full_name ?? null,
    cohort_year: profile.cohort_year,
    bylaw_id: plan.student.bylaw_id,
    bylaw_code: profile.bylaw_code,
    program_code: profile.program_code,
    track_code: profile.track_code,
    has_template: plan.has_template,
    credits_passed: summary.credits_passed,
    graduation_credits: summary.graduation_credits,
    progress_percent: summary.progress_percent,
    cgpa: summary.cgpa,
    cgpa_number: summary.cgpa == null ? null : Number(summary.cgpa),
    standing: summary.standing,
    standing_status: summary.standing ? "scored" : "not_scored",
    unresolved_count: summary.unresolved_count,
    flags: studentFlags(plan),
  };
}

// GET /api/advisor/students
export async function advisorStudents(advisorId, filters) {
  const term = await termOrThrow();
  const { plans } = await rosterPlans(advisorId, term);
  const text = (filters.q ?? "").toLowerCase();
  const rows = plans
    .map(studentRow)
    .filter(
      (row) =>
        (!text ||
          `${row.university_id} ${row.full_name ?? ""}`
            .toLowerCase()
            .includes(text)) &&
        (!filters.bylaw || row.bylaw_code === filters.bylaw) &&
        (!filters.standing ||
          (filters.standing === "not_scored"
            ? row.standing_status === "not_scored"
            : row.standing === filters.standing)) &&
        (!filters.flag || row.flags.includes(filters.flag)),
    );
  // CGPA is text from the record; sort it as a number.
  const sortable = rows.map((row) => ({ ...row, cgpa: row.cgpa_number }));
  const page = sortAndPage(sortable, filters, STUDENT_SORTS);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    ...page,
    items: page.items.map((row) => {
      const { cgpa_number: _n, ...original } = byId.get(row.id);
      return original;
    }),
  };
}

// The transcript in the advisor page's shape, with the attempt number of each course.
function transcriptOf(record) {
  const tries = new Map();
  return record.terms.map((t) => ({
    academic_term_id: t.term.id,
    academic_year: t.term.academic_year,
    term_type: t.term.term_type,
    credits_attempted: t.credits_attempted,
    credits_passed: t.credits_passed,
    term_gpa: t.term_gpa,
    courses: t.courses.map((c) => {
      tries.set(c.course_id, (tries.get(c.course_id) ?? 0) + 1);
      return { ...c, attempt_number: tries.get(c.course_id) };
    }),
  }));
}

// GET /api/advisor/students/:studentId
export async function advisorStudent(advisorId, studentId) {
  const { full_name: fullName, status } = await assertAssigned(
    advisorId,
    studentId,
  );
  const term = await termOrThrow();
  const plan = await buildStudentPlan(studentId, term);
  const { record } = plan;
  if (status !== "active") {
    // Left the program: history only, no plan, flags or credit limit.
    return {
      student_status: status,
      profile: {
        id: plan.student.id,
        ...record.profile,
        full_name: fullName ?? null,
        graduation_credits: record.summary.graduation_credits,
      },
      summary: {
        ...record.summary,
        standing_status: record.summary.standing ? "scored" : "not_scored",
      },
      transcript: transcriptOf(record),
    };
  }
  const cutoff =
    record.terms.filter((t) => t.term.id !== term.id).at(-1)?.term ?? null;
  return {
    student_status: status,
    profile: {
      id: plan.student.id,
      ...record.profile,
      full_name: fullName ?? null,
      graduation_credits: record.summary.graduation_credits,
    },
    summary: {
      ...record.summary,
      standing_status: record.summary.standing ? "scored" : "not_scored",
    },
    flags: studentFlags(plan),
    planning_term: termRow(term),
    information_cutoff_term: cutoff,
    transcript: transcriptOf(record),
    credit_limit: {
      ...plan.credit_limit,
      unevaluated_populations: [],
      data_gap_ids: [],
    },
  };
}

// GET /api/advisor/students/:studentId/plan: the plan sheet with the student's progress.
export async function advisorStudentPlan(advisorId, studentId) {
  const { status } = await assertAssigned(advisorId, studentId);
  if (status !== "active") {
    throw new AppError(
      403,
      "HISTORICAL_RECORDS_ONLY",
      "This student has left the program: only historical records are available.",
    );
  }
  return studentPlanProgress(studentId);
}

// GET /api/advisor/students/:studentId/custom-plan
export async function advisorCustomPlan(advisorId, studentId) {
  const { status } = await assertAssigned(advisorId, studentId);
  if (status !== "active") {
    throw new AppError(
      403,
      "HISTORICAL_RECORDS_ONLY",
      "This student has left the program: only historical records are available.",
    );
  }
  return customPlan(studentId);
}

// GET /api/advisor/students/:studentId/expected-graduation
export async function advisorExpectedGraduation(advisorId, studentId) {
  const { status } = await assertAssigned(advisorId, studentId);
  if (status !== "active") {
    throw new AppError(
      403,
      "HISTORICAL_RECORDS_ONLY",
      "This student has left the program: only historical records are available.",
    );
  }
  return expectedGraduation(studentId);
}

// POST /api/advisor/students/:studentId/add-drop/check (read-only)
export async function advisorAddDropCheck(advisorId, studentId, body) {
  const { status } = await assertAssigned(advisorId, studentId);
  if (status !== "active") {
    throw new AppError(
      403,
      "HISTORICAL_RECORDS_ONLY",
      "This student has left the program: only historical records are available.",
    );
  }
  return checkAddDrop(studentId, body);
}

// GET /api/advisor/students/:studentId/courses
export async function advisorStudentCourses(advisorId, studentId, filters) {
  const { full_name: fullName, status } = await assertAssigned(
    advisorId,
    studentId,
  );
  if (status !== "active") {
    throw new AppError(
      403,
      "HISTORICAL_RECORDS_ONLY",
      "This student has left the program: only historical records are available.",
    );
  }
  const term = await termOrThrow(filters.academic_term_id);
  const plan = await buildStudentPlan(studentId, term);
  const { rows: next } = await query(
    `SELECT level, min_credits_passed, source_reference FROM standing_band
      WHERE bylaw_id = $1 AND min_credits_passed > $2
      ORDER BY min_credits_passed LIMIT 1`,
    [plan.student.bylaw_id, plan.record.summary.credits_passed],
  );
  const items = plan.items
    .map((item) => ({
      ...item,
      plan_year: item.plan_study_year,
      plan_term: item.plan_term_type,
    }))
    .filter(
      (item) =>
        (!filters.eligibility || item.eligibility === filters.eligibility) &&
        (!filters.projection || item.projection === filters.projection),
    );
  return {
    profile: {
      id: plan.student.id,
      ...plan.record.profile,
      full_name: fullName ?? null,
    },
    summary: {
      ...plan.record.summary,
      standing_status: plan.record.summary.standing ? "scored" : "not_scored",
    },
    next_standing: next[0] ?? null,
    planning_term: termRow(term),
    planning_position: plan.planning_position,
    has_template: plan.has_template,
    source_sheet: plan.source_sheet,
    counts: plan.counts,
    items,
  };
}

// Courses in at least one advisee's remaining plan, with how many advisees have it and
// how many of them meet its requisites.
function adviseeDemand(plans) {
  const byCourse = new Map();
  for (const plan of plans)
    for (const item of plan.items) {
      const entry = byCourse.get(item.course_id) ?? { count: 0, eligible: 0 };
      entry.count += 1;
      if (item.eligibility === "eligible") entry.eligible += 1;
      byCourse.set(item.course_id, entry);
    }
  return byCourse;
}

// GET /api/advisor/dashboard
// progress is one page (lowest progress first); attention lists the first ATTENTION_LIMIT flagged
// students, the rest are on the students page (flag filter).
const ATTENTION_LIMIT = 5;
export async function advisorDashboard(
  advisor,
  { page = 1, page_size: pageSize = 10 } = {},
) {
  const term = await termOrThrow();
  const { plans, offerings } = await rosterPlans(advisor.id, term);
  const rows = plans.map(studentRow);
  const byBylaw = new Map();
  for (const row of rows) {
    const entry = byBylaw.get(row.bylaw_code) ?? {
      bylaw_id: row.bylaw_id,
      bylaw_code: row.bylaw_code,
      graduation_credits: row.graduation_credits,
      count: 0,
    };
    entry.count += 1;
    byBylaw.set(row.bylaw_code, entry);
  }
  const demand = adviseeDemand(plans);
  const statusOf = (id) => offerings.offeringFor(id).decision_status;
  const relevant = [...demand.keys()];
  const countStatus = (status) =>
    relevant.filter((id) => statusOf(id) === status).length;
  return {
    advisor: {
      id: Number(advisor.id),
      full_name: advisor.full_name,
      staff_code: advisor.staff_code ?? null,
    },
    planning_term: termRow(term),
    forecast_run: offerings.run,
    caseload: {
      total: rows.length,
      by_bylaw: [...byBylaw.values()],
      flagged_count: rows.filter((r) => r.flags.length).length,
      unresolved_attempt_count: rows.filter((r) => r.unresolved_count > 0)
        .length,
      without_template_count: rows.filter((r) => !r.has_template).length,
      not_scored_standing_count: rows.filter(
        (r) => r.standing_status === "not_scored",
      ).length,
    },
    progress: rows
      .map(({ cgpa_number: _n, ...row }) => ({ ...row, student_id: row.id }))
      .sort((a, b) => a.progress_percent - b.progress_percent)
      .slice((page - 1) * pageSize, page * pageSize),
    progress_page: { page, page_size: pageSize, total: rows.length },
    attention: rows
      .filter((r) => r.flags.length)
      .slice(0, ATTENTION_LIMIT)
      .map((r) => ({
        student_id: r.id,
        university_id: r.university_id,
        full_name: r.full_name,
        bylaw_code: r.bylaw_code,
        cgpa: r.cgpa,
        unresolved_count: r.unresolved_count,
        flags: r.flags,
      })),
    offering_overview: {
      advisee_relevant_course_count: relevant.length,
      open_count: countStatus("open"),
      not_open_count: countStatus("not_open"),
      not_decided_count: countStatus("not_decided"),
      not_forecast_count: countStatus("not_forecast"),
      catalog_course_count: offerings.byCourse.size,
    },
  };
}

async function coursesById(ids) {
  const { rows } = await query(
    `SELECT c.id::int AS id, c.code, c.title, c.credits, c.bylaw_id::int AS bylaw_id,
            b.code AS bylaw_code, c.counts_toward_degree, c.counts_in_gpa,
            c.counts_toward_registration_cap, c.source_reference
       FROM course c JOIN bylaw b ON b.id = c.bylaw_id WHERE c.id = ANY($1::bigint[])`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

// GET /api/advisor/offerings
export async function advisorOfferings(advisorId, filters) {
  const term = await termOrThrow(filters.academic_term_id);
  const { plans, offerings } = await rosterPlans(advisorId, term);
  const demand = adviseeDemand(plans);
  const ids = [...new Set([...offerings.byCourse.keys(), ...demand.keys()])];
  const courses = await coursesById(ids);
  const all = ids
    .filter((id) => courses.has(id))
    .map((id) => {
      const course = courses.get(id);
      const offering = offerings.offeringFor(id);
      return {
        course_id: id,
        code: course.code,
        title: course.title,
        credits: course.credits,
        bylaw_id: course.bylaw_id,
        bylaw_code: course.bylaw_code,
        ...offering,
        predicted_headcount:
          offering.predicted_headcount == null
            ? null
            : Number(offering.predicted_headcount),
        advisee_count: demand.get(id)?.count ?? 0,
        advisee_eligible_count: demand.get(id)?.eligible ?? 0,
      };
    });
  const text = (filters.q ?? "").toLowerCase();
  const rows = all.filter(
    (row) =>
      (!text || `${row.code} ${row.title}`.toLowerCase().includes(text)) &&
      (!filters.bylaw || row.bylaw_code === filters.bylaw) &&
      (!filters.method || row.method === filters.method) &&
      (!filters.decision_status ||
        row.decision_status === filters.decision_status) &&
      (filters.is_incomplete === undefined ||
        row.is_incomplete === filters.is_incomplete) &&
      (!filters.relevant || row.advisee_count > 0),
  );
  // Headcounts of the two bylaws are never added (BRIEF §6): totals are per bylaw.
  const byBylaw = new Map();
  for (const row of all) {
    if (row.predicted_headcount == null) continue;
    byBylaw.set(
      row.bylaw_code,
      (byBylaw.get(row.bylaw_code) ?? 0) + row.predicted_headcount,
    );
  }
  const page = sortAndPage(rows, filters, OFFERING_SORTS);
  return {
    planning_term: termRow(term),
    available_terms: await availableTerms(),
    forecast_run: offerings.run,
    totals: {
      course_count: all.filter((r) => r.offering_forecast_id != null).length,
      headcount_by_bylaw: [...byBylaw].map(([bylaw_code, total]) => ({
        bylaw_code,
        predicted_headcount: Math.round(total * 100) / 100,
      })),
      implied_sections: all.reduce(
        (s, r) => s + (r.implied_sections_total ?? 0),
        0,
      ),
      incomplete_course_count: all.filter((r) => r.is_incomplete).length,
      unresolved_pair_count: all.reduce(
        (s, r) => s + (r.unresolved_pair_count ?? 0),
        0,
      ),
      decided_count: all.filter((r) =>
        ["open", "not_open"].includes(r.decision_status),
      ).length,
      advisee_relevant_count: all.filter((r) => r.advisee_count > 0).length,
    },
    ...page,
  };
}

// GET /api/advisor/offerings/:courseId. Null for an unknown course (404).
export async function advisorOffering(advisorId, courseId, termId) {
  const course = (await coursesById([courseId])).get(courseId);
  if (!course) return null;
  const term = await termOrThrow(termId);
  const { plans, offerings } = await rosterPlans(advisorId, term);
  const [components, requisites] = await Promise.all([
    query(
      `SELECT component_type, weekly_contact_hours, lab_kind FROM course_component
        WHERE course_id = $1 ORDER BY component_type`,
      [courseId],
    ),
    query(
      `SELECT r.id::int AS requisite_id, r.group_number, r.requisite_type,
              rc.code AS required_course_code, sb.level AS standing_level,
              CASE WHEN r.requisite_type = 'credits' THEN r.min_credits_passed
                   ELSE sb.min_credits_passed END AS standing_min_credits,
              r.placement_id::int AS placement_id, r.source_reference
         FROM requisite r
         LEFT JOIN course rc ON rc.id = r.required_course_id
         LEFT JOIN standing_band sb ON sb.id = r.standing_band_id
        WHERE r.course_id = $1 ORDER BY r.group_number, r.id`,
      [courseId],
    ),
  ]);
  const offering = offerings.offeringFor(courseId);
  const detail = offerings.run
    ? await getForecastCourseDetail(offerings.run.id, courseId)
    : null;
  const decision = offerings.decision(courseId);
  return {
    course,
    components: components.rows,
    requisites: requisites.rows,
    planning_term: termRow(term),
    forecast_run: offerings.run,
    offering,
    forecast: detail && {
      lecture_class_size: detail.lecture_class_size,
      tutorial_class_size: detail.tutorial_class_size,
      lab_class_size: detail.lab_class_size,
      null_cap_student_count: detail.null_cap_student_count,
      first_year_undefined_student_count:
        detail.first_year_undefined_student_count,
      cap_flag_unknown_student_count: detail.cap_flag_unknown_student_count,
      source_reference: detail.source_reference,
      evidence: {
        by_rule: detail.by_rule,
        unresolved_reasons: detail.unresolved_reasons,
      },
    },
    decision,
    advisees: plans.flatMap((plan) => {
      const item = plan.items.find((i) => i.course_id === courseId);
      return item
        ? [
            {
              student_id: plan.student.id,
              university_id: plan.student.university_id,
              full_name: plan.full_name ?? null,
              eligibility: item.eligibility,
              projection: item.projection,
              attempts: item.attempts,
            },
          ]
        : [];
    }),
  };
}
