// Learned registration probability (2026-12-20). The hard rules stay: a course must be on the student's sheet, not
// passed, its requisites met, and offered in the target term type. Among those candidates, the chance that the student
// registers is learned from history instead of fixed rules: a logistic regression fitted in Node at run time on every
// past term before the cutoff (the label is "registered that term"), then applied to the target term. Deterministic:
// no randomness, fixed iterations, so a second run gives the same numbers. Headcount = sum of p.
import {
  calculateCgpa,
  calculatePassedCredits,
  evaluateRequisites,
  planningPosition,
} from "./forecastRulesEngine.utils.js";

const TYPE = { spring: 1, summer: 2, fall: 3 };
const orderOf = (year, type) => year * 10 + TYPE[type];
const FIRST_TRAINING_ORDER = 20211; // earlier terms hold few of today's students (the extract keeps only active ones)

// Features, in order. gap = sheet position of the course minus the student's position (0 = on time, -1 = one term
// behind, +1 = one term ahead); positions are 0 = Year 1 Fall, 1 = Year 1 Spring, 2 = Year 2 Fall ...
export const FEATURES = [
  "bias", "gap_le_-3", "gap_-2", "gap_-1", "gap_+1", "gap_+2", "gap_ge_+3", "slot_same_type",
  "failed_before", "withdrawn_before", "passed_credits", "cgpa", "cgpa_below_2", "enrolled_prev_regular",
  "target_summer", "target_spring", "type_share", "pool_member", "near_graduation",
];

/** Loads everything the model needs once; the backtest reuses it for every replay. */
export async function loadModelData(db) {
  const q = async (text, params = []) => (await db.query(text, params)).rows;
  const terms = await q("SELECT id::int AS id, academic_year, term_type FROM academic_term");
  const students = await q(await import("node:fs/promises").then((fs) => fs.readFile(new URL("../../db/queries/forecast_students.sql", import.meta.url), "utf8")));
  const attempts = await q(
    `SELECT e.student_id::text AS student_id, e.course_id::text AS course_id, e.attempt_state, e.letter,
            t.academic_year, t.term_type, (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END) AS term_order,
            c.credits, c.counts_in_gpa, c.counts_toward_degree, c.counts_toward_registration_cap, c.bylaw_id::text AS bylaw_id
       FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id JOIN course c ON c.id = e.course_id
       JOIN student s ON s.id = e.student_id JOIN program p ON p.id = s.program_id AND p.code = 'CS'`,
  );
  const slots = await q(
    `SELECT ps.plan_template_id::text AS template_id, ps.course_id::text AS course_id, ps.study_year, ps.term_type, ps.position
       FROM plan_slot ps WHERE ps.course_id IS NOT NULL`,
  );
  const requisites = await q(
    `SELECT r.course_id::text AS course_id, r.group_number, r.requisite_type, r.required_course_id,
            CASE WHEN r.requisite_type = 'credits' THEN r.min_credits_passed ELSE sb.min_credits_passed END AS min_credits_passed,
            sb.max_credits_passed, sb.level AS standing_level, r.placement_id
       FROM requisite r LEFT JOIN standing_band sb ON sb.id = r.standing_band_id`,
  );
  const grades = await q(
    `SELECT gs.bylaw_id::text AS bylaw_id, gse.letter, gse.grade_points FROM grade_scale_entry gse JOIN grade_scale gs ON gs.id = gse.grade_scale_id`,
  );
  const pools = await q("SELECT DISTINCT course_id::text AS course_id FROM elective_pool_course");
  const courses = await q("SELECT id::text AS id, code, credits FROM course");
  const points = new Map(grades.map((g) => [`${g.bylaw_id}:${String(g.letter).trim().toUpperCase()}`, g.grade_points == null ? null : Number(g.grade_points)]));
  for (const a of attempts) {
    a.term_order = Number(a.term_order);
    a.grade_points = points.get(`${a.bylaw_id}:${String(a.letter ?? "").trim().toUpperCase()}`) ?? null;
  }
  const byStudent = new Map();
  for (const a of attempts) (byStudent.get(a.student_id) ?? byStudent.set(a.student_id, []).get(a.student_id)).push(a);
  const slotsByTemplate = new Map();
  for (const s of slots) (slotsByTemplate.get(s.template_id) ?? slotsByTemplate.set(s.template_id, []).get(s.template_id)).push(s);
  const reqByCourse = new Map();
  for (const r of requisites) (reqByCourse.get(r.course_id) ?? reqByCourse.set(r.course_id, []).get(r.course_id)).push(r);
  // Seats per course and term type with the term order, for the "offered in this term type" share.
  const seatsByCourse = new Map();
  for (const a of attempts) (seatsByCourse.get(a.course_id) ?? seatsByCourse.set(a.course_id, []).get(a.course_id)).push([a.term_order, a.term_type]);
  return { credits: new Map(courses.map((c) => [c.id, Number(c.credits)])), codes: new Map(courses.map((c) => [c.id, c.code])), terms, students, byStudent, slotsByTemplate, reqByCourse, seatsByCourse, poolMembers: new Set(pools.map((p) => p.course_id)) };
}

const position = (studyYear, termType) => (studyYear - 1) * 2 + (termType === "fall" ? 0 : termType === "spring" ? 1 : 1.5);

// Share of a course's past seats (before `beforeOrder`) that fell in `type`; null with fewer than 10 seats.
function typeShare(data, courseId, type, beforeOrder) {
  const seats = (data.seatsByCourse.get(courseId) ?? []).filter(([o]) => o < beforeOrder);
  if (seats.length < 10) return null;
  return seats.filter(([, t]) => t === type).length / seats.length;
}

// Candidate rows for one term. `known(a)` says which attempts are known as of then; `assumePassed` turns blank-grade
// (active) attempts into passes, as the rules engine does for a term still in progress.
function candidates(data, term, knownBefore, assumePassed) {
  const rows = [];
  const termOrder = orderOf(term.academic_year, term.term_type);
  const regularOrders = data.terms.filter((t) => t.term_type !== "summer").map((t) => orderOf(t.academic_year, t.term_type)).sort((a, b) => a - b);
  const prevRegular = [...regularOrders].reverse().find((o) => o < termOrder);
  const shareCache = new Map();
  for (const student of data.students) {
    if (!student.plan_template_id) continue;
    const all = data.byStudent.get(String(student.student_id)) ?? [];
    if (!all.length || Math.min(...all.map((a) => a.term_order)) > termOrder) continue; // not started yet
    let before = all.filter((a) => a.term_order < knownBefore);
    if (assumePassed) before = before.map((a) => (a.attempt_state === "active" ? { ...a, attempt_state: "passed" } : a));
    const passed = new Set(before.filter((a) => a.attempt_state === "passed").map((a) => a.course_id));
    const failed = new Set(before.filter((a) => a.attempt_state === "failed").map((a) => a.course_id));
    const withdrawn = new Set(before.filter((a) => a.attempt_state === "withdrawn").map((a) => a.course_id));
    const latest = new Map();
    for (const a of [...before].sort((x, y) => x.term_order - y.term_order)) latest.set(a.course_id, a.attempt_state);
    const passedCredits = calculatePassedCredits(before);
    const cgpa = calculateCgpa(before);
    const pos = planningPosition(before, term);
    const studentPos = position(pos.study_year, term.term_type);
    const enrolledPrev = prevRegular != null && all.some((a) => a.term_order === prevRegular && a.term_order < knownBefore);
    const remaining = Math.max(0, Number(student.graduation_credits ?? 135) - passedCredits);
    const best = new Map();
    for (const slot of data.slotsByTemplate.get(String(student.plan_template_id)) ?? []) {
      if (passed.has(slot.course_id)) continue;
      const gap = position(Number(slot.study_year), slot.term_type) - studentPos;
      const prev = best.get(slot.course_id);
      if (!prev || Math.abs(gap) < Math.abs(prev.gap)) best.set(slot.course_id, { gap, slotType: slot.term_type });
    }
    // Retakes: a failed or withdrawn course that is not on the sheet (or already listed) is a candidate too.
    for (const courseId of new Set([...failed, ...withdrawn])) {
      if (!passed.has(courseId) && !best.has(courseId)) best.set(courseId, { gap: -1, slotType: null, retake: true });
    }
    // CSCI 495 "or concurrent" (as in the rules engine): this term's on-time sheet courses count toward its credits.
    const onTimeCredits = [...best].filter(([, b]) => Math.round(b.gap) === 0)
      .reduce((t, [id]) => t + Number(data.credits.get(id) ?? 0), 0);
    for (const [courseId, { gap, slotType }] of best) {
      const req = data.reqByCourse.get(courseId) ?? [];
      const concurrent = data.codes.get(courseId) === "CSCI 495" ? onTimeCredits : 0;
      const ok = evaluateRequisites(req, { passedCourseIds: passed, courseAttemptStates: latest, passedCredits: passedCredits + concurrent, student });
      if (ok !== "satisfied") continue;
      const key = `${courseId}:${term.term_type}`;
      if (!shareCache.has(key)) shareCache.set(key, typeShare(data, courseId, term.term_type, knownBefore));
      const share = shareCache.get(key);
      // Hard rule kept from the engine: a course (almost) never taken in this term type is not offered then.
      if (share != null && share < 0.05) continue;
      const g = Math.round(gap);
      rows.push({
        studentId: String(student.student_id),
        courseId,
        x: [
          1, g <= -3 ? 1 : 0, g === -2 ? 1 : 0, g === -1 ? 1 : 0, g === 1 ? 1 : 0, g === 2 ? 1 : 0, g >= 3 ? 1 : 0,
          slotType === term.term_type ? 1 : 0, failed.has(courseId) ? 1 : 0, withdrawn.has(courseId) ? 1 : 0,
          passedCredits / 135, (cgpa ?? 2.5) / 4, cgpa != null && cgpa < 2 ? 1 : 0, enrolledPrev ? 1 : 0,
          term.term_type === "summer" ? 1 : 0, term.term_type === "spring" ? 1 : 0, share ?? 0.5,
          data.poolMembers.has(courseId) ? 1 : 0, remaining <= 20 ? 1 : 0,
        ],
      });
    }
  }
  return rows;
}

const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

// Newton-Raphson (IRLS) with a small L2 penalty; 12 iterations is far past convergence for 19 features.
export function fitLogistic(rows, labels, { l2 = 1, iterations = 12, sampleWeights = null } = {}) {
  const d = rows[0]?.length ?? FEATURES.length;
  let w = new Array(d).fill(0);
  for (let it = 0; it < iterations; it++) {
    const grad = new Array(d).fill(0);
    const hess = Array.from({ length: d }, () => new Array(d).fill(0));
    for (let i = 0; i < rows.length; i++) {
      const x = rows[i];
      let z = 0;
      for (let j = 0; j < d; j++) z += w[j] * x[j];
      const p = sigmoid(z);
      const sw = sampleWeights ? sampleWeights[i] : 1;
      const r = sw * p * (1 - p);
      const e = sw * (p - labels[i]);
      for (let j = 0; j < d; j++) {
        if (x[j] === 0) continue;
        grad[j] += e * x[j];
        const rx = r * x[j];
        for (let k = j; k < d; k++) if (x[k] !== 0) hess[j][k] += rx * x[k];
      }
    }
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < j; k++) hess[j][k] = hess[k][j];
      if (j > 0) { grad[j] += l2 * w[j]; hess[j][j] += l2; }
      hess[j][j] += 1e-9;
    }
    const step = solve(hess, grad);
    w = w.map((v, j) => v - step[j]);
  }
  return w;
}

function solve(a, b) {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

// Weight of one past term when learning for `target` (Omar's idea, 2026-12-20): the same season counts fully, another
// season counts `otherSeason`; each year back multiplies by `decay`. decay 1 and otherSeason 1 = every term equal.
export function termWeight(term, target, { decay = 1, otherSeason = 1 } = {}) {
  const idx = (t) => t.academic_year * 3 + TYPE[t.term_type];
  const yearsBack = (idx(target) - idx(term)) / 3;
  return (term.term_type === target.term_type ? 1 : otherSeason) * decay ** yearsBack;
}

/**
 * Learned demand for `target` with information up to `cutoff` (both term rows with academic_year and term_type).
 * Training: every term from 2021 to the cutoff, each with what was known before it. Returns head count per course id,
 * the per-student lines, and the fitted weights (for the run's record).
 */
export function learnedDemand(data, target, cutoff, weighting = {}) {
  const cutoffOrder = orderOf(cutoff.academic_year, cutoff.term_type);
  const training = data.terms
    .filter((t) => { const o = orderOf(t.academic_year, t.term_type); return o >= FIRST_TRAINING_ORDER && o <= cutoffOrder; })
    .sort((a, b) => orderOf(a.academic_year, a.term_type) - orderOf(b.academic_year, b.term_type));
  const X = [];
  const y = [];
  const sw = [];
  for (const term of training) {
    const weight = termWeight(term, target, weighting);
    const order = orderOf(term.academic_year, term.term_type);
    const registered = new Set();
    for (const [sid, list] of data.byStudent) for (const a of list) if (a.term_order === order) registered.add(`${sid}:${a.course_id}`);
    for (const row of candidates(data, term, order, false)) {
      X.push(row.x);
      y.push(registered.has(`${row.studentId}:${row.courseId}`) ? 1 : 0);
      sw.push(weight);
    }
  }
  const weights = fitLogistic(X, y, { sampleWeights: sw });
  // Registrations of terms between the cutoff and the target (no grades yet, e.g. Fall 2026 for Spring 2027) are
  // known: count them, blank grades as passed, like the rules engine. Graded rows there exist only in a backtest copy.
  const lines = candidates(data, target, orderOf(target.academic_year, target.term_type), true).map((row) => ({
    studentId: row.studentId,
    courseId: row.courseId,
    p: sigmoid(row.x.reduce((t, v, j) => t + v * weights[j], 0)),
  }));
  const byCourse = new Map();
  for (const l of lines) byCourse.set(l.courseId, (byCourse.get(l.courseId) ?? 0) + l.p);
  return { byCourse, lines, weights, trainingRows: X.length };
}
