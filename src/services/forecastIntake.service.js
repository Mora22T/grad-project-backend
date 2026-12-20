// Expected starters of a forecast run (2026-12-20). The registration data stops at the newest starter; a run for a
// later term would otherwise leave out every Year 1 and Year 2 student who started after that. The coordinator states
// how many starters to expect per start term. They are an assumption, stored with the run, and join the course
// rows as plain headcount: count x adherence at their position on the sheet. No student rows, no credit cap.
import { AppError } from "../utils/AppError.js";

const REGULAR = { spring: 1, fall: 3 };
const orderOf = (year, type) => year * 10 + ({ spring: 1, summer: 2, fall: 3 })[type];
const ORDER_SQL = "(t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END)";

// Order of the newest first term among the CS students in the data (null when there are none).
export async function latestStarterOrder(db) {
  const { rows } = await db.query(
    `SELECT max(first_order) AS order FROM (
       SELECT min(${ORDER_SQL}) AS first_order
         FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id
         JOIN student s ON s.id = e.student_id JOIN program p ON p.id = s.program_id AND p.code = 'CS'
        GROUP BY e.student_id) x`,
  );
  return rows[0].order == null ? null : Number(rows[0].order);
}

// adherence[i]: share of a starting cohort that registers for a sheet course at position i of the plan (i = 0 is Year 1
// Fall, 1 Year 1 Spring, 2 Year 2 Fall ...). Measured on the fall cohorts of at least 50 students on the old bylaw's
// general sheet (English 1, Calculus 1), over the slot courses of that position, up to the cutoff. It folds in dropout,
// failing and falling behind, so a starter does not count as taking every sheet course.
export async function loadAdherence(db, cutoffOrder) {
  const { rows } = await db.query(
    `WITH reg AS (
       SELECT id, ${ORDER_SQL} AS o, dense_rank() OVER (ORDER BY ${ORDER_SQL}) AS rn
         FROM academic_term t WHERE t.term_type IN ('spring', 'fall') AND ${ORDER_SQL} <= $1),
     seen AS (
       SELECT DISTINCT e.student_id, e.course_id, reg.rn FROM enrollment e JOIN reg ON reg.id = e.academic_term_id
         JOIN student s ON s.id = e.student_id JOIN program p ON p.id = s.program_id AND p.code = 'CS'),
     first AS (SELECT student_id, min(rn) AS f FROM seen GROUP BY student_id),
     cohort AS (
       SELECT f.f, count(*) AS n FROM first f JOIN reg ON reg.rn = f.f AND reg.o % 10 = 3 GROUP BY f.f HAVING count(*) >= 50),
     last AS (SELECT max(rn) AS m FROM reg),
     tpl AS (
       SELECT pt.id FROM plan_template pt JOIN bylaw b ON b.id = pt.bylaw_id AND b.code = 'old_cs'
         JOIN program p ON p.id = pt.program_id AND p.code = 'CS' JOIN track tr ON tr.id = pt.track_id AND tr.code = 'general'
        WHERE pt.english_path = 'english_1' AND pt.math_path = 'calculus_1' LIMIT 1),
     slot AS (
       SELECT ((ps.study_year - 1) * 2 + CASE ps.term_type WHEN 'fall' THEN 0 ELSE 1 END) AS i, ps.course_id
         FROM plan_slot ps JOIN tpl ON tpl.id = ps.plan_template_id WHERE ps.course_id IS NOT NULL),
     hit AS (
       SELECT slot.i, cohort.f, slot.course_id, count(DISTINCT seen.student_id) AS got
         FROM slot CROSS JOIN cohort JOIN first ON first.f = cohort.f
         JOIN seen ON seen.student_id = first.student_id AND seen.course_id = slot.course_id AND seen.rn = cohort.f + slot.i
        GROUP BY 1, 2, 3)
     SELECT slot.i, slot.course_id::text AS course_id, COALESCE(sum(hit.got), 0)::float AS got, sum(cohort.n)::float AS base
       FROM slot CROSS JOIN cohort CROSS JOIN last
       LEFT JOIN hit ON hit.i = slot.i AND hit.f = cohort.f AND hit.course_id = slot.course_id
      WHERE cohort.f + slot.i <= last.m
      GROUP BY slot.i, slot.course_id`,
    [cutoffOrder],
  );
  const byPosition = [];
  const byCourse = new Map();
  const sums = [];
  for (const row of rows) {
    const i = Number(row.i);
    if (!(Number(row.base) > 0)) continue;
    byCourse.set(`${i}:${row.course_id}`, Math.min(1, Number(row.got) / Number(row.base)));
    sums[i] = { got: (sums[i]?.got ?? 0) + Number(row.got), base: (sums[i]?.base ?? 0) + Number(row.base) };
  }
  sums.forEach((x, i) => { byPosition[i] = Math.min(1, x.got / x.base); });
  for (let i = 0; i < byPosition.length; i++) if (byPosition[i] == null) byPosition[i] = byPosition[i - 1] ?? 1;
  return { byPosition, byCourse };
}

function regularTermsBetween(startOrder, targetOrder) {
  let count = 0;
  for (let y = Math.floor(startOrder / 10); y <= Math.floor(targetOrder / 10); y++) {
    for (const t of Object.values(REGULAR)) {
      const o = y * 10 + t;
      if (o >= startOrder && o < targetOrder) count += 1;
    }
  }
  return count;
}

// Checks the coordinator's list against the data and the target; returns the intake with term rows.
export async function validateIntake(db, intake, target) {
  if (!intake?.length) return [];
  const targetOrder = orderOf(target.academic_year, target.term_type);
  const newest = await latestStarterOrder(db);
  const { rows: terms } = await db.query(
    "SELECT id::int AS id, academic_year, term_type FROM academic_term WHERE id = ANY($1::bigint[])",
    [intake.map((i) => i.termId)],
  );
  const byId = new Map(terms.map((t) => [t.id, t]));
  const seen = new Set();
  return intake.map(({ termId, count, bylaw }) => {
    const term = byId.get(Number(termId));
    const fail = (message) => { throw new AppError(400, "INVALID_EXPECTED_INTAKE", message); };
    if (!term) fail("An expected-intake term does not exist.");
    if (seen.has(term.id)) fail("A start term can appear only once in the expected intake.");
    seen.add(term.id);
    if (!REGULAR[term.term_type]) fail("Starters begin in a fall or spring term, not summer.");
    const order = orderOf(term.academic_year, term.term_type);
    if (order > targetOrder) fail("An expected-intake term cannot be after the target term.");
    if (newest != null && order <= newest) fail("The data already has starters for that term; expected intake is only for later terms.");
    // Old bylaw by default (Omar, 2026-12-20): the data holds no student of the 2025 bylaw (not one enrolment in a 2025
    // course, and the 13 students with CSC101-111 started in 2023-2024), so starters are assumed to follow the old bylaw.
    // The bylaw can still be set per start term for the day 2025-bylaw students appear.
    return { ...term, order, count: Number(count), bylaw: bylaw ?? "old_cs" };
  });
}

// Plain lines for the course rows and the head count per pool box. Empty for a summer target (no first-year
// summer sheet). Assumption: starters follow the general-track, English 1, Calculus 1 sheet of their bylaw
// (the sheets match until Year 3), and they are not trimmed by the credit cap.
export async function intakeDemand(db, intake, target, adherence, perBylaw) {
  const lines = [];
  const pools = new Map();
  const targetType = target.term_type;
  if (!intake.length || !REGULAR[targetType]) return { lines, pools };
  const targetOrder = orderOf(target.academic_year, targetType);
  for (const start of intake) {
    const code = start.bylaw;
    const { rows } = await db.query(
      `SELECT pt.id::int AS id, pt.bylaw_id::int AS bylaw_id
         FROM plan_template pt JOIN bylaw b ON b.id = pt.bylaw_id JOIN program p ON p.id = pt.program_id AND p.code = 'CS'
         LEFT JOIN track tr ON tr.id = pt.track_id
        WHERE b.code = $1 AND pt.english_path = 'english_1' AND pt.math_path = 'calculus_1'
        ORDER BY (tr.code = 'general') DESC NULLS LAST, pt.id LIMIT 1`,
      [code],
    );
    const template = rows[0];
    if (!template) continue;
    const k = regularTermsBetween(start.order, targetOrder);
    const position = (start.term_type === "fall" ? 0 : 1) + k;
    const year = Math.floor(position / 2) + 1;
    if ((position % 2 === 0 ? "fall" : "spring") !== targetType) continue;
    const fallback = adherence.byPosition.length ? adherence.byPosition[Math.min(position, adherence.byPosition.length - 1)] : 1;
    const slots = perBylaw.get(String(template.bylaw_id))?.slots ?? [];
    for (const slot of slots) {
      if (Number(slot.plan_template_id) !== template.id || Number(slot.study_year) !== year || slot.term_type !== targetType) continue;
      const share = (slot.course_id != null && adherence.byCourse.get(`${position}:${slot.course_id}`)) || fallback;
      const headcount = start.count * share;
      if (slot.course_id != null) lines.push({ courseId: slot.course_id, p: headcount, isUnresolved: false, method: "simple_count", synthetic: true, intake: true });
      else if (slot.elective_pool_id != null) pools.set(String(slot.elective_pool_id), (pools.get(String(slot.elective_pool_id)) ?? 0) + headcount);
    }
  }
  return { lines, pools };
}
