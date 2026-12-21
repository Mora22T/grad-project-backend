// Reads of stored forecast runs (list, courses, detail, pools, CSV export). The run itself is computed and stored by
// forecastRulesEngine.service.js.
import { latestStarterOrder } from "./forecastIntake.service.js";
import { sortAndPage } from "../utils/list.js";
import { csvCell } from "./adminAudit.service.js";
import { forecastRange, forecastReviewReasons, forecastSizing } from "./forecastRulesEngine.utils.js";

const RUN_ROWS = `
  SELECT f.forecast_run_id AS id, f.forecast_run_id, f.academic_term_id::int AS academic_term_id,
         f.information_cutoff_term_id::int AS information_cutoff_term_id,
         'completed' AS status, regexp_replace(min(f.source_reference), '; (coordinator estimate [0-9.]+|marked offered, no estimate \\(low confidence\\))', '') AS method_label,
         NULL::text AS started_by_name, min(f.created_at) AS started_at,
         max(f.created_at) AS finished_at, count(*)::int AS course_count,
         count(*) FILTER (WHERE f.is_incomplete)::int AS incomplete_course_count,
         NULL::int AS students_without_template, NULL::text AS error_message,
         CASE WHEN bool_or(f.headcount_p80 IS NOT NULL) THEN coalesce(min(f.sizing_level), 'p80') END AS sizing_level,
         sum(f.implied_lecture_sections)::int AS lecture_sections,
         CASE WHEN bool_or(f.headcount_p80 IS NOT NULL) THEN sum(CASE WHEN f.lecture_class_size > 0 THEN ceil(f.predicted_headcount / f.lecture_class_size) END)::int END AS lecture_sections_mean,
         CASE WHEN bool_and(f.headcount_p70 IS NOT NULL OR f.headcount_p80 IS NULL) AND bool_or(f.headcount_p70 IS NOT NULL) THEN sum(CASE WHEN f.lecture_class_size > 0 THEN ceil(coalesce(f.headcount_p70, f.predicted_headcount) / f.lecture_class_size) END)::int END AS lecture_sections_p70,
         CASE WHEN bool_or(f.headcount_p80 IS NOT NULL) THEN sum(CASE WHEN f.lecture_class_size > 0 THEN ceil(coalesce(f.headcount_p80, f.predicted_headcount) / f.lecture_class_size) END)::int END AS lecture_sections_p80,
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

export async function findRun(runId) {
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
  const items = rows.slice(start, start + page_size);
  const pool = await db();
  const newest = await latestStarterOrder(pool);
  const { rows: intakeRows } = await pool.query(
    `SELECT i.forecast_run_id, i.student_count::int AS student_count, i.bylaw_code, t.academic_year, t.term_type
       FROM forecast_run_intake i JOIN academic_term t ON t.id = i.start_term_id
      WHERE i.forecast_run_id = ANY($1::uuid[]) ORDER BY t.academic_year, t.term_type`,
    [items.map((item) => item.forecast_run_id)],
  );
  for (const item of items) {
    // The run is only as complete as its starters: say where the data stops and what was added by hand.
    item.latest_starter_term = newest == null ? null : { academic_year: Math.floor(newest / 10), term_type: ({ 1: "spring", 2: "summer", 3: "fall" })[newest % 10] };
    item.expected_intake = intakeRows.filter((row) => row.forecast_run_id === item.forecast_run_id)
      .map(({ academic_year, term_type, student_count, bylaw_code }) => ({ academic_year, term_type, student_count, bylaw_code }));
  }
  return { items, total: rows.length, page, page_size };
}

// GET /api/forecast-runs/:runId/pools: the head count on each elective / general-education pool box.
export async function listForecastPools(runId) {
  const { rows } = await (await db()).query(
    `SELECT p.id::int AS elective_pool_id, p.name AS pool_name, l.predicted_headcount
       FROM forecast_pool_line l JOIN elective_pool p ON p.id = l.elective_pool_id
      WHERE l.forecast_run_id = $1::uuid ORDER BY p.name`,
    [runId],
  );
  return rows;
}

// GET /api/forecast-runs/:runId/zero-forecast-warnings: courses that CS students took in numbers in the regular term
// before the target, but that this run forecasts at (almost) zero. The engine counts a course only in the seasons history
// shows it in, so a course that moves season (CSCI 315, CSCI 465, CSCI 482 in Fall 2026: 28, 56 and 8 registered) gets no
// forecast; this lists them so the coordinator can mark them as offered or enter an estimate. A warning only: no number
// changes. Threshold: at least ZERO_WARNING_MIN CS registrations in that previous term (chosen 2026-12-21 on Fall 2026).
export const ZERO_WARNING_MIN = 20;
export async function zeroForecastWarnings(runId) {
  const run = await findRun(runId);
  if (!run) return null;
  const pool = await db();
  const { rows: prev } = await pool.query(
    `SELECT p.id::int AS id, p.academic_year, p.term_type
       FROM academic_term t
       JOIN academic_term p ON p.term_type <> 'summer'
        AND (p.academic_year * 10 + CASE p.term_type WHEN 'spring' THEN 1 ELSE 3 END)
          < (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END)
      WHERE t.id = $1 AND EXISTS (SELECT 1 FROM enrollment e WHERE e.academic_term_id = p.id)
      ORDER BY p.academic_year DESC, CASE p.term_type WHEN 'spring' THEN 1 ELSE 3 END DESC LIMIT 1`,
    [run.academic_term_id],
  );
  if (!prev.length) return { forecast_run_id: runId, previous_term: null, min_registrations: ZERO_WARNING_MIN, items: [] };
  const { rows: items } = await pool.query(
    `SELECT c.id::int AS course_id, c.code AS course_code, c.title AS course_title,
            count(*)::int AS previous_term_registrations,
            coalesce(max(f.predicted_headcount), 0)::float AS forecast
       FROM enrollment e
       JOIN student s ON s.id = e.student_id
       JOIN program p ON p.id = s.program_id AND p.code = 'CS'
       JOIN course c ON c.id = e.course_id
       LEFT JOIN offering_forecast f ON f.forecast_run_id = $1::uuid AND f.course_id = c.id
      WHERE e.academic_term_id = $2
      GROUP BY c.id, c.code, c.title
     HAVING count(*) >= $3 AND coalesce(max(f.predicted_headcount), 0) < 0.5
      ORDER BY count(*) DESC, c.code`,
    [runId, prev[0].id, ZERO_WARNING_MIN],
  );
  return {
    forecast_run_id: runId,
    previous_term: { academic_year: prev[0].academic_year, term_type: prev[0].term_type },
    min_registrations: ZERO_WARNING_MIN,
    items,
  };
}

// GET /api/forecast-runs/:runId/accuracy: the run's forecast against the seats CS students actually hold in the target
// term, per course. `available` is false until the term has registrations. Weighted error = sum |forecast - registered|
// / sum registered; bias = (sum forecast - sum registered) / sum registered. Null when nobody registered.
export async function forecastRunAccuracy(runId) {
  const run = await findRun(runId);
  if (!run) return null;
  const { rows } = await (await db()).query(
    `SELECT f.course_id::int AS course_id, c.code AS course_code, c.title AS course_title,
            f.predicted_headcount::float AS forecast, f.headcount_low::float AS stored_low, f.headcount_high::float AS stored_high,
            (SELECT count(*)::int FROM enrollment e JOIN student s ON s.id = e.student_id
               JOIN program p ON p.id = s.program_id AND p.code = 'CS'
              WHERE e.academic_term_id = f.academic_term_id AND e.course_id = f.course_id) AS registered
       FROM offering_forecast f JOIN course c ON c.id = f.course_id
      WHERE f.forecast_run_id = $1::uuid ORDER BY c.code`,
    [runId],
  );
  const items = rows.map((r) => {
    const { stored_low: storedLow, stored_high: storedHigh, ...rest } = r;
    const { headcount_low: low, headcount_high: high } = forecastRange(r.forecast, null, { low: storedLow, high: storedHigh });
    return {
      ...rest,
      difference: Number((r.registered - r.forecast).toFixed(2)),
      within_range: low == null ? null : r.registered >= low && r.registered <= high,
    };
  });
  const registered = items.reduce((t, r) => t + r.registered, 0);
  const forecast = items.reduce((t, r) => t + r.forecast, 0);
  const ranged = items.filter((r) => r.within_range != null);
  const round = (v) => Number(v.toFixed(3));
  return {
    forecast_run_id: runId,
    academic_term_id: run.academic_term_id,
    available: registered > 0,
    total_forecast: Number(forecast.toFixed(2)),
    total_registered: registered,
    weighted_error: registered ? round(items.reduce((t, r) => t + Math.abs(r.difference), 0) / registered) : null,
    bias: registered ? round((forecast - registered) / registered) : null,
    within_range_share: registered && ranged.length ? round(ranged.filter((r) => r.within_range).length / ranged.length) : null,
    items,
  };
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

// The same term one year earlier (Fall 2026 -> Fall 2025): how many CS students registered for each course, to put next
// to the forecast. Registrations are the enrollment rows, whatever the grade. Null seats mean the data has no
// registrations for that term, which is not the same as 0.
async function previousYearSeats(pool, termId) {
  const { rows: [prev] } = await pool.query(
    `SELECT p.id::int AS id, p.academic_year, p.term_type
       FROM academic_term t
       JOIN academic_term p ON p.term_type = t.term_type AND p.academic_year = t.academic_year - 1
      WHERE t.id = $1`,
    [termId],
  );
  if (!prev) return { label: null, seats: null };
  const { rows } = await pool.query(
    `SELECT e.course_id::int AS course_id, count(DISTINCT e.student_id)::int AS seats
       FROM enrollment e
       JOIN student s ON s.id = e.student_id
       JOIN program pr ON pr.id = s.program_id AND pr.code = 'CS'
      WHERE e.academic_term_id = $1
      GROUP BY e.course_id`,
    [prev.id],
  );
  const label = `${prev.term_type} ${prev.academic_year}`;
  return { label, seats: rows.length ? new Map(rows.map((r) => [r.course_id, r.seats])) : null };
}

// needs_review / review_reasons: the forecast looks off against last year's registrations (forecastReviewReasons).
function reviewColumns(previous, courseId, forecast) {
  const reasons = previous.seats == null ? [] : forecastReviewReasons(forecast, previous.seats.get(courseId) ?? 0);
  return { needs_review: reasons.length > 0, review_reasons: reasons };
}

// The comparison columns of one course row. change = forecast (whole seats) minus last year's registrations.
function previousYearColumns(previous, courseId, forecast) {
  if (previous.seats == null) {
    return { previous_year_term: previous.label, previous_year_registered: null, change_vs_previous_year: null, change_vs_previous_year_pct: null };
  }
  const registered = previous.seats.get(courseId) ?? 0;
  const change = Math.round(Number(forecast)) - registered;
  return {
    previous_year_term: previous.label,
    previous_year_registered: registered,
    change_vs_previous_year: change,
    change_vs_previous_year_pct: registered > 0 ? Math.round((100 * change) / registered) : null,
  };
}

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
         f.headcount_p80, f.headcount_p70, f.sizing_level, f.demand_by_source, f.headcount_low AS stored_low, f.headcount_high AS stored_high,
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
  const previous = await previousYearSeats(await db(), rows[0].academic_term_id);
  const text = (filters.q ?? "").toLowerCase();
  const items = rows
    .map((row) => {
      const decision = decisions.get(row.course_id) ?? null;
      return {
        ...row,
        ...previousYearColumns(previous, row.course_id, row.predicted_headcount),
        ...reviewColumns(previous, row.course_id, row.predicted_headcount),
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
      const { stored_low: low, stored_high: high, ...rest } = original;
      return { ...rest, ...forecastRange(rest.predicted_headcount, rest.lecture_class_size, { low, high }), ...forecastSizing(rest) };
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
  const { rule_numbers: _ruleNumbers, stored_low: low, stored_high: high, ...forecast } = row;
  return {
    ...forecast,
    ...forecastRange(forecast.predicted_headcount, forecast.lecture_class_size, { low, high }),
    ...forecastSizing(forecast),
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
  "predicted_headcount", "previous_year_term", "previous_year_registered", "change_vs_previous_year", "change_vs_previous_year_pct", "headcount_low", "headcount_high", "headcount_p70", "headcount_p80", "sizing_level", "lecture_class_size", "tutorial_class_size", "lab_class_size",
  "implied_lecture_sections", "lecture_sections_low", "lecture_sections_high", "implied_tutorial_sections", "implied_lab_sections",
  "unresolved_pair_count", "null_cap_student_count", "first_year_undefined_student_count",
  "cap_flag_unknown_student_count", "is_incomplete", "lines_rule_1", "lines_rule_2",
  "lines_rule_3", "lines_rule_4", "lines_rule_5", "lines_rule_6", "lines_unresolved",
  "lines_trimmed_by_cap", "source_reference", "demand_by_source",
];

// GET /api/forecast-runs/export: every course row of the term's runs (or one run), newest run
// first, all result columns plus the pair-line counts per rule. No student ids (evidence-format.md).
const SEAT_COLUMNS = ["predicted_headcount", "headcount_low", "headcount_high", "headcount_p70", "headcount_p80"];
export async function exportForecastCsv({ termId, runId }) {
  const { rows } = await (await db()).query(
    `SELECT f.forecast_run_id AS run_id, f.created_at AS run_created_at,
            t.academic_year AS target_term_year, t.term_type AS target_term_type,
            ct.academic_year AS cutoff_term_year, ct.term_type AS cutoff_term_type,
            c.id::int AS course_id, c.code AS course_code, c.title AS course_title, c.credits, b.code AS bylaw_code,
            f.method, f.predicted_headcount, f.lecture_class_size, f.tutorial_class_size,
            f.lab_class_size, f.implied_lecture_sections, f.implied_tutorial_sections,
            f.implied_lab_sections, f.unresolved_pair_count, f.null_cap_student_count,
            f.first_year_undefined_student_count, f.cap_flag_unknown_student_count,
            f.is_incomplete, f.headcount_p80, f.headcount_p70, f.sizing_level, f.headcount_low AS stored_low, f.headcount_high AS stored_high,
            f.demand_by_source,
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
  const previous = rows.length ? await previousYearSeats(await db(), termId) : { label: null, seats: null };
  for (const raw of rows) {
    const row = { ...raw, ...previousYearColumns(previous, raw.course_id, raw.predicted_headcount), ...forecastRange(raw.predicted_headcount, raw.lecture_class_size, { low: raw.stored_low, high: raw.stored_high }), sizing_level: forecastSizing(raw).sizing_level,
      demand_by_source: raw.demand_by_source == null ? null : Object.entries(raw.demand_by_source).map(([k, v]) => `${k}=${Math.round(Number(v))}`).join(" ") };
    // Seats are exported as whole numbers (2026-12-21); the stored values keep their decimals and the sections are
    // already counted from them.
    for (const c of SEAT_COLUMNS) if (row[c] != null) row[c] = Math.round(Number(row[c]));
    lines.push(EXPORT_COLUMNS.map((c) => csvCell(row[c])).join(","));
  }
  return `${lines.join("\n")}\n`;
}

// GET /api/forecast-runs/offerable-courses: the old-bylaw courses a coordinator can mark as offered in a run's term
// (every course on a study-plan sheet or in an elective pool).
export async function listOfferableCourses() {
  const { rows } = await (await db()).query(
    `SELECT DISTINCT c.id::int AS id, c.code, c.title, c.credits
       FROM course c JOIN bylaw b ON b.id = c.bylaw_id AND b.code = 'old_cs'
      WHERE c.id IN (SELECT course_id FROM plan_slot WHERE course_id IS NOT NULL
                     UNION SELECT course_id FROM elective_pool_course)
      ORDER BY c.code`,
  );
  return rows;
}
