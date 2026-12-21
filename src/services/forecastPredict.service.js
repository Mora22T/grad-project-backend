// Predictive forecast (core logic v5, 2026-12-20; proposal, see docs/forecast-core-logic-v5.md).
//
// The bylaw rules say what a student may take; past semesters say what students like this one actually took.
//   1. Who: CS students of the old bylaw enrolled in the last term with known registrations (R). Track and paths are
//      inferred from courses up to R, so a backtest never looks at the future.
//   2. Monte Carlo over courses still in progress (no grade yet): pass or fail per draw, from the course pass rate
//      shifted by the student's CGPA. A student whose remaining credits reach 0 has graduated and is out of that draw.
//   3. Continuation: P(registers next term), by CGPA band and standing. Then choice: P(takes the course | continues),
//      a smoothed empirical rate per course x kind (meets prerequisites / outside prerequisites / retake) x plan lag.
//      Prerequisites are soft: "outside prerequisites" is its own kind and its own source.
//   4. Elective and general-education boxes: P(fills an open box this term) per pool x plan lag, then the pick is
//      spread over the pool's courses by their recent share in the same season.
//   5. The bylaw credit cap per draw (sheet order, graduating allowance), exactly as the rules engine matches it.
// Deterministic: a seeded generator, so a second run gives the same numbers.
import {
  calculateCgpa,
  calculatePassedCredits,
  countRegularSemestersBeforeTarget,
  evaluateRequisites,
  matchCreditLimit,
  planningPosition,
} from "./forecastRulesEngine.utils.js";

const TYPE = { spring: 1, summer: 2, fall: 3 };
export const orderOf = (term) => Number(term.academic_year) * 10 + TYPE[term.term_type];

// Frozen settings (v5 section 9). Change only by a recorded decision, never while scoring.
export const PREDICT_SETTINGS = Object.freeze({
  draws: 1000,
  seed: 20261220,
  firstTrainingOrder: 20223, // transitions into Fall 2022 or later (options trainFrom / trainThrough override, for split tests)
  smoothing: 5, // pseudo-students pulling a cell toward its parent rate
  minPassAttempts: 30, // fewer graded attempts: the pass rate of the course level
  // A course counts as offered in a season with at least 2 seats and 2% of its seats there, or at least 2 seats in that
  // season in the last two years (new offerings, first big cohorts). Was 5 / 5% / 3: the first cohort to reach a course
  // (CSCI 490 in Fall 2025: 47 registered against 4 earlier fall seats) was dropped. Tuned 2026-12-20 on Fall 2024 to
  // Fall 2025 only; 1 / 0 / 1 gave more coverage in two terms and less in Fall 2025.
  minOfferedSeats: 2,
  minOfferedShare: 0.02,
  recentSeasonSeats: 2,
  // Weight of a training term per year back. 0.5 (Omar's idea, 2026-12-20): better in all 5 backtest terms it changes.
  recencyDecay: 0.5,
  // Level check on the last known term (see calibrationRatios): 7-term error 0.425 -> 0.398, bias -20% -> -8%.
  calibrate: true,
  // Rounds of the level check. 1 = one ratio measured on the previous term. More rounds measure the leftover gap through
  // the same probability ceiling and credit cap. Tried 2 and 3 on Fall 2024 - Fall 2025 (2026-12-20): bias on modelled
  // students improves in all 3 terms, error and sections get worse, so 1 stays (docs/forecast-core-logic-v5.md).
  calibrationRounds: 1,
  // Lowest ratio the level check may apply to a source (0.5: it can halve a source, not more).
  ratioFloor: 0.5,
  // Extra seats (Poisson mean) added to the widened draws of small forecasts only: unmodelled registrations matter most there.
  smallFloor: 0,
  // Weighted students at or above a cap needed before its exception allowance is used.
  minAllowanceStudents: 20,
  // Load top-up (experiment, 2026-12-21): a student whose chosen courses fall short of the credit load students like them
  // register (learned per cap and standing) adds their next most likely candidates up to that load, never above the cap.
  // Real students replace a course they cannot take; independent picks leave the gap empty (tuning-term bias -10.9%).
  loadTopUp: false,
  // General-education group (experiment, 2026-12-21): a named sheet slot whose course belongs to a pool with no track (the
  // general-education pool) is read as a slot of that pool. Any passed pool course, or a course accepted in place of a
  // member (slot_accepted_course), fills one; open slots pick a course by past shares, never one the student passed.
  genEdGroup: false,
  // Real timing (experiment, 2026-12-21): a named sheet course sits at the plan position where students really took it
  // for the first time (median over the last `timingYears` years before the known data, at least `timingMin` students),
  // instead of the sheet's position. Lags, and so the learned rates, are read against that position.
  realTiming: false,
  timingYears: 3,
  timingMin: 30,
  // Same-season training terms a run needs before the prediction replaces the rules (real data 2026: 3-4).
  minTrainingTerms: 2,
});

// Track and path inference, as load_students.sql does it, from course codes taken up to a term.
const MEDIA = new Set(["CSCI 451", "CSCI 452", "CSCI 455", "CSCI 456", "CSCI 457", "CSCI 458", "CSCI 459"]);
const BIG_DATA = new Set(["CSCI 461", "CSCI 462", "CSCI 464", "CSCI 465", "CSCI 467", "CSCI 469"]);

/** Everything the model reads, loaded once (a backtest reuses it for every replay). */
export async function loadPredictData(db) {
  const q = async (text, params = []) => (await db.query(text, params)).rows;
  const terms = (await q("SELECT id::int AS id, academic_year, term_type FROM academic_term ORDER BY id"))
    .map((t) => ({ ...t, order: orderOf(t) })).sort((a, b) => a.order - b.order);
  const students = await q(
    `SELECT s.id::text AS student_id, s.bylaw_id::text AS bylaw_id, b.code AS bylaw_code, b.graduation_credits
       FROM student s JOIN bylaw b ON b.id = s.bylaw_id JOIN program p ON p.id = s.program_id AND p.code = 'CS'
      WHERE s.status = 'active' AND b.code = 'old_cs' ORDER BY s.id`);
  const attempts = await q(
    `SELECT e.student_id::text AS student_id, e.course_id::text AS course_id, e.attempt_state, e.letter,
            t.academic_year, t.term_type, c.code, c.credits, c.counts_in_gpa, c.counts_toward_degree,
            c.counts_toward_registration_cap, c.bylaw_id::text AS bylaw_id
       FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id JOIN course c ON c.id = e.course_id
       JOIN student s ON s.id = e.student_id JOIN program p ON p.id = s.program_id AND p.code = 'CS'
      ORDER BY e.student_id, t.academic_year, t.term_type, e.course_id, e.id`);
  const grades = await q(
    "SELECT gs.bylaw_id::text AS bylaw_id, gse.letter, gse.grade_points FROM grade_scale_entry gse JOIN grade_scale gs ON gs.id = gse.grade_scale_id");
  const points = new Map(grades.map((g) => [`${g.bylaw_id}:${String(g.letter).trim().toUpperCase()}`, g.grade_points == null ? null : Number(g.grade_points)]));
  for (const a of attempts) {
    a.term_order = orderOf(a);
    a.grade_points = points.get(`${a.bylaw_id}:${String(a.letter ?? "").trim().toUpperCase()}`) ?? null;
  }
  const templates = await q(
    `SELECT pt.id::text AS id, pt.bylaw_id::text AS bylaw_id, tr.code AS track, pt.english_path, pt.math_path
       FROM plan_template pt JOIN track tr ON tr.id = pt.track_id JOIN program p ON p.id = pt.program_id AND p.code = 'CS' ORDER BY pt.id`);
  const slots = await q(
    `SELECT plan_template_id::text AS template_id, course_id::text AS course_id, elective_pool_id::text AS pool_id,
            study_year, term_type, position FROM plan_slot ORDER BY plan_template_id, study_year, position, id`);
  const requisites = await q(
    `SELECT r.course_id::text AS course_id, r.group_number, r.requisite_type, r.required_course_id,
            CASE WHEN r.requisite_type = 'credits' THEN r.min_credits_passed ELSE sb.min_credits_passed END AS min_credits_passed,
            sb.max_credits_passed, r.placement_id
       FROM requisite r LEFT JOIN standing_band sb ON sb.id = r.standing_band_id ORDER BY r.course_id, r.group_number, r.id`);
  const poolRows = await q("SELECT elective_pool_id::text AS pool_id, course_id::text AS course_id FROM elective_pool_course ORDER BY 1, 2");
  const courses = await q("SELECT id::text AS id, code, credits, counts_toward_registration_cap FROM course ORDER BY id");
  const groupRows = await q(`SELECT ep.id::text AS pool_id, epc.course_id::text AS course_id FROM elective_pool ep
       JOIN elective_pool_course epc ON epc.elective_pool_id = ep.id WHERE ep.track_id IS NULL
     UNION SELECT ep.id::text, sac.accepted_course_id::text FROM elective_pool ep
       JOIN elective_pool_course epc ON epc.elective_pool_id = ep.id
       JOIN slot_accepted_course sac ON sac.slot_course_id = epc.course_id WHERE ep.track_id IS NULL ORDER BY 1, 2`);
  const limits = await q("SELECT * FROM credit_limit ORDER BY id");
  const sizes = await q("SELECT component, course_id::text AS course_id, size FROM class_size ORDER BY id");

  const group = (rows, key) => {
    const map = new Map();
    for (const r of rows) (map.get(r[key]) ?? map.set(r[key], []).get(r[key])).push(r);
    return map;
  };
  const byStudent = group(attempts, "student_id");
  for (const list of byStudent.values()) list.sort((a, b) => a.term_order - b.term_order);
  const pools = new Map();
  for (const r of poolRows) (pools.get(r.pool_id) ?? pools.set(r.pool_id, new Set()).get(r.pool_id)).add(r.course_id);
  // General-education group: no-track pools with their members' accepted substitutes; course -> pool for named slots.
  const groupPools = new Map();
  const groupOf = new Map();
  for (const r of groupRows) {
    (groupPools.get(r.pool_id) ?? groupPools.set(r.pool_id, new Set()).get(r.pool_id)).add(r.course_id);
    if (pools.get(r.pool_id)?.has(r.course_id)) groupOf.set(r.course_id, r.pool_id);
  }
  const lecture = { default: 60, byCourse: new Map() };
  for (const s of sizes) if (s.component === "lecture") (s.course_id == null ? (lecture.default = s.size) : lecture.byCourse.set(s.course_id, s.size));
  return {
    terms,
    students,
    byStudent,
    templates,
    slotsByTemplate: group(slots, "template_id"),
    reqByCourse: group(requisites, "course_id"),
    pools,
    groupPools,
    groupOf,
    courses: new Map(courses.map((c) => [c.id, { ...c, credits: Number(c.credits) }])),
    limitsByBylaw: group(limits, "bylaw_id"),
    lecture,
    seatsByCourse: group(attempts.map((a) => ({ course_id: a.course_id, order: a.term_order, type: a.term_type, student_id: a.student_id })), "course_id"),
  };
}

// ---- small helpers -------------------------------------------------------------------------------------------------

// Last term the model learns from: the known data, or earlier when the model is frozen (option trainThrough, a fixed
// train/test split). Student records are still read up to knownThrough: they are the input, not something learned.
const learnedThrough = (ctx) => (ctx.trainThrough == null ? ctx.knownThrough : Math.min(ctx.knownThrough, ctx.trainThrough));
const trainStart = (ctx) => ctx.trainFrom ?? PREDICT_SETTINGS.firstTrainingOrder;

// Real timing: course -> median plan position of first attempts in main terms, from (knownThrough - years, knownThrough].
const timingCache = new WeakMap();
function realTimingOf(data, knownThrough) {
  const perData = timingCache.get(data) ?? timingCache.set(data, new Map()).get(data);
  if (perData.has(knownThrough)) return perData.get(knownThrough);
  const from = knownThrough - 10 * PREDICT_SETTINGS.timingYears;
  const positions = new Map();
  for (const list of data.byStudent.values()) {
    const seen = new Set();
    for (const a of list) {
      if (a.term_order > knownThrough) break;
      if (seen.has(a.course_id)) continue;
      seen.add(a.course_id);
      if (a.term_order <= from || a.term_type === "summer") continue;
      const term = { term_type: a.term_type, academic_year: a.academic_year };
      const pos = position(planningPosition(list.filter((x) => x.term_order < a.term_order), term).study_year, a.term_type);
      (positions.get(a.course_id) ?? positions.set(a.course_id, []).get(a.course_id)).push(pos);
    }
  }
  const out = new Map();
  for (const [id, list] of positions) {
    if (list.length < PREDICT_SETTINGS.timingMin) continue;
    list.sort((x, y) => x - y);
    out.set(id, list[Math.floor(list.length / 2)]);
  }
  perData.set(knownThrough, out);
  return out;
}

// Pool members as the model sees them: with the general-education group on, a no-track pool also holds accepted courses.
const membersOf = (data, ctx, poolId) => (ctx?.genEdGroup && data.groupPools?.get(poolId)) || data.pools.get(poolId) || new Set();

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const logit = (p) => Math.log(p / (1 - p));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const clampP = (p) => Math.min(0.999, Math.max(0.001, p));
const position = (studyYear, termType) => (studyYear - 1) * 2 + (termType === "fall" ? 0 : termType === "spring" ? 1 : 1.5);
const lagBucket = (gap) => Math.max(-3, Math.min(3, Math.round(gap)));
const level = (code) => (/\s(\d)/.exec(code ?? "")?.[1] ?? "0");
const cgpaBand = (cgpa) => (cgpa == null ? "n" : cgpa < 2 ? "lo" : cgpa < 3 ? "mid" : "hi");
const standing = (credits) => (credits < 36 ? 1 : credits < 71 ? 2 : credits < 106 ? 3 : 4);
const isMain = (t) => t.term_type !== "summer";

/** Counts y of n per key; rate() shrinks a key toward a parent rate with k pseudo-observations. */
class Tally {
  constructor() { this.n = new Map(); this.y = new Map(); }
  add(key, label, w = 1) { this.n.set(key, (this.n.get(key) ?? 0) + w); if (label) this.y.set(key, (this.y.get(key) ?? 0) + w); }
  rate(key, parent, k) { const n = this.n.get(key) ?? 0; return ((this.y.get(key) ?? 0) + k * parent) / (n + k); }
  raw(key) { const n = this.n.get(key) ?? 0; return n ? (this.y.get(key) ?? 0) / n : null; }
}

// ---- the student's state at a point in time ------------------------------------------------------------------------

function trackOf(seen) {
  const codes = new Set(seen.map((a) => a.code));
  const media = [...codes].some((c) => MEDIA.has(c));
  const big = [...codes].some((c) => BIG_DATA.has(c));
  return media && big ? "general" : media ? "media" : big ? "big_data" : null;
}

// `track` forces a track (the track-share step); otherwise it comes from the track courses taken (none = General).
function templateFor(data, student, seen, track = null) {
  const codes = new Set(seen.map((a) => a.code));
  const chosen = track ?? trackOf(seen) ?? "general";
  const english = codes.has("ENGL 001") ? "intensive" : "english_1";
  const math = codes.has("MATH 100") ? "precalculus" : "calculus_1";
  return data.templates.find((t) => t.bylaw_id === student.bylaw_id && t.track === chosen && t.english_path === english && t.math_path === math)?.id ?? null;
}

// Track shares (experiment, option `trackShares`): which track students chose once they could. Reference: the two most
// recent fall cohorts (20+ students) whose Year 3 Spring is known (first fall + 28 <= knownThrough), counting only students
// who reached 71 passed credits by then. Both tracks, or none, count as General. Newer cohort 1, older 0.5.
const TRACK_DECISION_POSITION = 5; // position(3, "spring"): track courses start here; a target at or before it is undecided
function trackShares(data, knownThrough) {
  const firstTerm = new Map();
  for (const [sid, list] of data.byStudent) if (list.length) firstTerm.set(sid, list[0].term_order);
  const cohorts = data.terms.filter((x) => x.term_type === "fall" && x.order + 28 <= knownThrough)
    .map((x) => ({ x, ids: data.students.map((s) => s.student_id).filter((sid) => firstTerm.get(sid) === x.order) }))
    .filter((c) => c.ids.length >= 20).slice(-2);
  const tally = { big_data: 0, media: 0, general: 0 };
  for (const [i, c] of cohorts.entries()) {
    const w = 0.5 ** (cohorts.length - 1 - i);
    for (const sid of c.ids) {
      const seen = (data.byStudent.get(sid) ?? []).filter((a) => a.term_order <= knownThrough);
      if (calculatePassedCredits(seen) < 71) continue;
      tally[trackOf(seen) ?? "general"] += w;
    }
  }
  const total = tally.big_data + tally.media + tally.general;
  if (!total) return null;
  let acc = 0;
  return { shares: Object.fromEntries(Object.entries(tally).map(([k, v]) => [k, v / total])), cohorts: cohorts.map((c) => c.x.order),
    list: Object.entries(tally).map(([track, v]) => ({ track, cum: (acc += v / total) })) };
}

/** Facts the choice model needs, from attempts with known outcomes (in-progress ones already resolved by the caller). */
function stateOf(attempts) {
  const passed = new Set();
  const latest = new Map();
  for (const a of attempts) { latest.set(a.course_id, a.attempt_state); if (a.attempt_state === "passed") passed.add(a.course_id); }
  const owed = new Set([...latest].filter(([id, s]) => !passed.has(id) && (s === "failed" || s === "withdrawn")).map(([id]) => id));
  // WP: withdrawn by the doctor's ruling, so it meets no prerequisite; but students act after a WP almost as after a
  // pass (about 1% retake). The model keeps the rule and learns that behaviour separately ("wp" kinds below).
  const lastLetter = new Map();
  for (const a of attempts) lastLetter.set(a.course_id, String(a.letter ?? "").trim().toUpperCase());
  const wp = new Set([...owed].filter((id) => lastLetter.get(id) === "WP"));
  // Best letter group of each passed course (A, B, C, D; P and TR have no grade to improve).
  const bestPoints = new Map();
  for (const a of attempts) if (a.attempt_state === "passed" && a.grade_points != null) bestPoints.set(a.course_id, Math.max(bestPoints.get(a.course_id) ?? -1, a.grade_points));
  return { passed, latest, owed, wp, bestPoints, passedCredits: calculatePassedCredits(attempts), cgpa: calculateCgpa(attempts) };
}

// shortcut: tuning-only override of the offered rule (backtest --offered-*), module-level, not for runs; remove if the rule stops being tuned.
let offeredRuleOverride = null;
export function setOfferedRule(rule) { offeredRuleOverride = rule; }

// Whether a course runs in a season: at least 5 seats and 5% of its seats there, before `beforeOrder`.
function offeredIn(data, cache, courseId, type, beforeOrder) {
  // Courses the coordinator marked as offered in the target season (set after training, like the list below).
  if (cache.marked && cache.marked.type === type && cache.marked.ids.has(String(courseId))) return true;
  if (cache.list && cache.list.type === type) return cache.list.ids.has(courseId); // the coordinator's offering list
  const key = `${courseId}:${type}:${beforeOrder}`;
  if (!cache.has(key)) {
    const seats = (data.seatsByCourse.get(courseId) ?? []).filter((s) => s.order < beforeOrder);
    const inType = seats.filter((s) => s.type === type).length;
    const recent = seats.filter((s) => s.type === type && s.order >= beforeOrder - 20).length;
    const rule = offeredRuleOverride ?? PREDICT_SETTINGS;
    cache.set(key, seats.length > 0 && ((inType >= rule.minOfferedSeats && inType / seats.length >= rule.minOfferedShare)
      || recent >= rule.recentSeasonSeats));
  }
  return cache.get(key);
}

/**
 * Candidate courses and open boxes for one student entering `term`, from a resolved state.
 * Course kinds: "retake" (failed or withdrawn, not passed), "elig" (on the sheet, prerequisites met), "out" (on the
 * sheet, prerequisites not met). Positions order the credit-cap walk (sheet order; retakes off the sheet first,
 * outside-prerequisite courses last).
 */
function candidatesFor(data, ctx, student, templateId, state, term, studentPos) {
  const slots = data.slotsByTemplate.get(templateId) ?? [];
  const best = new Map();
  const named = new Set();
  const boxes = [];
  for (const slot of slots) {
    const sheetPos = position(Number(slot.study_year), slot.term_type);
    const gap = (slot.course_id && ctx.timing?.get(slot.course_id) != null ? ctx.timing.get(slot.course_id) : sheetPos) - studentPos;
    if (slot.course_id && ctx.genEdGroup && data.groupOf.has(slot.course_id)) {
      boxes.push({ poolId: data.groupOf.get(slot.course_id), gap, position: Number(slot.position) });
    } else if (slot.course_id) {
      named.add(slot.course_id);
      if (state.passed.has(slot.course_id)) continue;
      const prev = best.get(slot.course_id);
      if (!prev || Math.abs(gap) < Math.abs(prev.gap)) best.set(slot.course_id, { gap, position: Number(slot.position) });
    } else if (slot.pool_id) {
      boxes.push({ poolId: slot.pool_id, gap, position: Number(slot.position) });
    }
  }
  for (const id of state.owed) if (!best.has(id)) best.set(id, { gap: -1, position: -1, offSheet: true });
  // CSCI 495 "or concurrent": this term's on-time sheet courses count toward its credit requisite (locked rule).
  const onTime = [...best].filter(([, b]) => Math.round(b.gap) === 0 && !b.offSheet)
    .reduce((t, [id]) => t + (data.courses.get(id)?.credits ?? 0), 0);
  const courses = [];
  for (const [courseId, b] of best) {
    const course = data.courses.get(courseId);
    if (!course || !offeredIn(data, ctx.offered, courseId, term.term_type, learnedThrough(ctx) + 1)) continue;
    let kind = state.wp.has(courseId) ? "retake_wp" : "retake";
    if (!state.owed.has(courseId)) {
      const concurrent = course.code === "CSCI 495" ? onTime : 0;
      const reqs = data.reqByCourse.get(courseId) ?? [];
      const ok = evaluateRequisites(reqs, {
        passedCourseIds: state.passed, courseAttemptStates: state.latest, passedCredits: state.passedCredits + concurrent, student,
      });
      kind = "elig";
      if (ok === "not_satisfied") {
        const withWp = state.wp.size > 0 && evaluateRequisites(reqs, {
          passedCourseIds: new Set([...state.passed, ...state.wp]), courseAttemptStates: state.latest, passedCredits: state.passedCredits + concurrent, student,
        }) !== "not_satisfied";
        kind = withWp ? "out_wp" : "out";
      }
    }
    courses.push({ courseId, kind, lag: lagBucket(b.gap), credits: course.credits, position: kind === "out" || kind === "out_wp" ? 2000 + b.position : b.position });
  }
  // Repeats of a passed course (the highest grade counts, so some students retake to improve it), by best letter group.
  for (const [courseId, points] of state.bestPoints) {
    const course = data.courses.get(courseId);
    if (!course || !offeredIn(data, ctx.offered, courseId, term.term_type, learnedThrough(ctx) + 1)) continue;
    const grade = points >= 3.7 ? "A" : points >= 2.7 ? "B" : points >= 1.7 ? "C" : "D";
    courses.push({ courseId, kind: "repeat", lag: grade, credits: course.credits, position: 3000 });
  }
  // Boxes: each pool's slots in sheet order; the first ones count as filled by passed member courses.
  const open = [];
  const byPool = new Map();
  for (const box of boxes.sort((a, b) => a.position - b.position)) (byPool.get(box.poolId) ?? byPool.set(box.poolId, []).get(box.poolId)).push(box);
  for (const [poolId, list] of byPool) {
    const members = membersOf(data, ctx, poolId);
    // In the group, a failed or withdrawn member is retaken (a retake candidate) and so takes one of the slots too.
    const retaken = ctx.genEdGroup && data.groupPools.has(poolId) ? [...state.owed].filter((id) => members.has(id)).length : 0;
    const filled = retaken + [...state.passed].filter((id) => members.has(id) && !named.has(id)).length;
    for (const box of list.slice(filled)) open.push({ poolId, lag: lagBucket(box.gap), position: box.position, credits: 3 });
  }
  return { courses, boxes: open, named };
}

// ---- training ------------------------------------------------------------------------------------------------------

// Training repeats the same past transitions in every predictTerm call (main, calibration, two backcast terms), so their
// facts are cached per loaded dataset. A WeakMap keyed by the data object: a copy (withoutTermsFrom) gets its own cache.
// Run time 2026-12-20, Spring 2027 on the real data: see PREDICT_SETTINGS.
const factCache = new WeakMap();
function cacheOf(data) {
  return factCache.get(data) ?? factCache.set(data, { facts: new Map(), candidates: new Map() }).get(data);
}

/** One student's move from `prev` to `next`: null when not enrolled in prev or nothing left to pass. */
function transitionFacts(data, student, prev, next, eventualThrough = null) {
  const cache = cacheOf(data).facts;
  const key = `${student.student_id}|${prev.order}|${next.order}|${eventualThrough ?? ""}`;
  if (cache.has(key)) return cache.get(key);
  const all = data.byStudent.get(student.student_id) ?? [];
  let fact = null;
  if (all.some((a) => a.term_order === prev.order)) {
    const before = all.filter((a) => a.term_order <= prev.order);
    const state = stateOf(before);
    if (Number(student.graduation_credits) - state.passedCredits > 0) {
      const registered = new Set(all.filter((a) => a.term_order === next.order).map((a) => a.course_id));
      // With track shares, a past transition uses the track the student had chosen by the last known term (data before
      // the cutoff only), so the learned rates read "a Big Data student at this position", not "an undecided one".
      // Only the track is taken from later data; the English and math paths stay what was known at the time.
      const templateId = registered.size ? templateFor(data, student, before, eventualThrough == null ? null
        : trackOf(all.filter((a) => a.term_order <= eventualThrough)) ?? "general") : null;
      const studentPos = templateId ? position(planningPosition(before, next).study_year, next.term_type) : null;
      // Credits registered against the cap the bylaw gave the student (not for students whose remaining credits all fit:
      // the graduating allowance has no cap). Training only: it shows how often students register above the cap.
      let credits = 0;
      for (const id of registered) { const c = data.courses.get(id); if (c && c.counts_toward_registration_cap !== false) credits += Number(c.credits ?? 0); }
      const remaining = Number(student.graduation_credits) - state.passedCredits;
      const cap = registered.size && remaining > credits ? matchCreditLimit({ limits: data.limitsByBylaw.get(student.bylaw_id) ?? [], bylawCode: student.bylaw_code,
        termType: next.term_type, cgpa: state.cgpa, regularSemesters: countRegularSemestersBeforeTarget(before, next), firstSemester: false, graduating: false }).maximum : null;
      fact = { state, registered, templateId, studentPos, credits, cap };
    }
  }
  cache.set(key, fact);
  return fact;
}

// Candidates also depend on what counts as offered (history before knownThrough + 1); training never uses a list.
function trainingCandidates(data, ctx, student, templateId, state, next, studentPos) {
  const cache = cacheOf(data).candidates;
  const key = `${student.student_id}|${next.order}|${learnedThrough(ctx)}|${templateId}|${ctx.genEdGroup ? "g" : ""}|${ctx.timing ? "t" : ""}`;
  if (!cache.has(key)) cache.set(key, candidatesFor(data, ctx, student, templateId, state, next, studentPos));
  return cache.get(key);
}

function previousMain(data, order) {
  return [...data.terms].reverse().find((t) => t.order < order && isMain(t)) ?? null;
}

/**
 * Learns, from past transitions of the target's season up to the last known term, the continuation rates, the choice
 * rates, the box rates and each pool course's share, plus the in-progress pass model (course pass rate + CGPA shift).
 */
function train(data, ctx, target) {
  const season = target.term_type;
  const continuation = new Tally();
  const choice = new Tally();
  const box = new Tally();
  const k = PREDICT_SETTINGS.smoothing;
  const transitions = data.terms.filter((t) => t.term_type === season && t.order >= trainStart(ctx) && t.order <= learnedThrough(ctx));
  // Main terms of the other season too, only for each course's rate across seasons: the fallback for a course with no
  // history in this season (newly offered in it), instead of the average of all courses.
  const otherSeason = data.terms.filter((t) => isMain(t) && t.term_type !== season && t.order >= trainStart(ctx) && t.order <= learnedThrough(ctx));
  const cross = new Tally();
  const aboveCap = new Map(); // cap -> (credits above it -> weight), students who registered at or above their cap
  const loads = new Map(); // "cap|standing" and "cap" -> (credits registered -> weight), students with a cap who registered
  const shares = new Map(); // pool -> course -> weighted picks
  const other = new Map();
  let otherStudents = 0;
  const observed = new Map(); // same-season term -> students seen
  for (const next of [...transitions, ...otherSeason]) {
    const same = next.term_type === season;
    const prev = season === "summer" ? data.terms.find((t) => t.academic_year === next.academic_year && t.term_type === "spring") : previousMain(data, next.order);
    if (!prev) continue;
    const yearsBack = (target.order - next.order) / 10;
    const w = (ctx.recencyDecay ?? PREDICT_SETTINGS.recencyDecay) ** Math.max(0, Math.round(yearsBack) - 1);
    for (const student of data.students) {
      const fact = transitionFacts(data, student, prev, next, ctx.trackShares ? ctx.knownThrough : null);
      if (!fact) continue;
      const { state, registered, templateId, studentPos } = fact;
      if (same && fact.cap != null && fact.credits >= fact.cap) {
        // Students who fill their cap: how far above it they registered (0 = exactly at it), by cap value.
        const m = aboveCap.get(fact.cap) ?? aboveCap.set(fact.cap, new Map()).get(fact.cap);
        m.set(fact.credits - fact.cap, (m.get(fact.credits - fact.cap) ?? 0) + w);
      }
      if (same) {
        continuation.add(`${cgpaBand(state.cgpa)}:${standing(state.passedCredits)}`, registered.size > 0, w);
        observed.set(next.order, (observed.get(next.order) ?? 0) + 1);
      }
      if (!registered.size || !templateId) continue;
      const cand = trainingCandidates(data, ctx, student, templateId, state, next, studentPos);
      for (const c of cand.courses) cross.add(`${c.courseId}|${c.kind}`, registered.has(c.courseId), w);
      if (!same) continue;
      if (fact.cap != null) {
        // Load on what the simulation itself picks from (candidates and open boxes, within the cap): "other courses" and
        // credits above the cap have their own sources, so they stay out of the load the top-up aims for.
        let load = 0;
        for (const c of cand.courses) if (registered.has(c.courseId)) load += c.credits;
        const boxPools = new Map();
        for (const b of cand.boxes) boxPools.set(b.poolId, (boxPools.get(b.poolId) ?? 0) + 1);
        for (const [poolId, n] of boxPools) {
          const members = membersOf(data, ctx, poolId);
          load += 3 * Math.min(n, [...registered].filter((id) => members.has(id) && !cand.named.has(id) && !cand.courses.some((c) => c.courseId === id)).length);
        }
        load = Math.min(load, fact.cap);
        for (const key of [`${fact.cap}|${standing(state.passedCredits)}`, `${fact.cap}`]) {
          const m = loads.get(key) ?? loads.set(key, new Map()).get(key);
          m.set(load, (m.get(load) ?? 0) + w);
        }
      }
      for (const c of cand.courses) {
        const label = registered.has(c.courseId);
        choice.add(`${c.courseId}|${c.kind}|${c.lag}`, label, w);
        choice.add(`${c.courseId}|${c.kind}`, label, w);
        choice.add(`*|${c.kind}|${c.lag}`, label, w);
        choice.add(`*|${c.kind}`, label, w);
      }
      // Box picks: registered pool courses that are not named on the sheet and not a candidate course, one per box.
      const candidateIds = new Set(cand.courses.map((c) => c.courseId));
      const used = new Set();
      for (const b of cand.boxes) {
        const members = membersOf(data, ctx, b.poolId);
        const pick = [...registered].find((id) => members.has(id) && !cand.named.has(id) && !candidateIds.has(id) && !used.has(id));
        if (pick) used.add(pick);
        box.add(`${b.poolId}|${b.lag}`, Boolean(pick), w);
        box.add(`${b.poolId}`, Boolean(pick), w);
        box.add(`*|${b.lag}`, Boolean(pick), w);
        if (pick) {
          const m = shares.get(b.poolId) ?? shares.set(b.poolId, new Map()).get(b.poolId);
          m.set(pick, (m.get(pick) ?? 0) + 0.5 ** Math.max(0, yearsBack - 1));
        }
      }
      // Other courses: registrations no candidate or box explains, as a rate per continuing student and course.
      otherStudents += w;
      for (const id of registered) if (!candidateIds.has(id) && !used.has(id)) other.set(id, (other.get(id) ?? 0) + w);
    }
  }
  const choiceRate = (c) => {
    const global = choice.rate(`*|${c.kind}|${c.lag}`, choice.raw(`*|${c.kind}`) ?? 0.1, k);
    const anySeason = cross.rate(`${c.courseId}|${c.kind}`, choice.raw(`*|${c.kind}`) ?? 0.1, k);
    const course = choice.rate(`${c.courseId}|${c.kind}`, anySeason, k);
    // Course-level rate shifted by the lag effect of all courses, then the cell itself pulls toward that.
    const parent = clampP(sigmoid(logit(clampP(course)) + logit(clampP(global)) - logit(clampP(choice.raw(`*|${c.kind}`) ?? 0.1))));
    return choice.rate(`${c.courseId}|${c.kind}|${c.lag}`, parent, k);
  };
  const boxRate = (b) => box.rate(`${b.poolId}|${b.lag}`, box.rate(`${b.poolId}`, box.raw(`*|${b.lag}`) ?? 0.2, k), k);
  const contGlobal = [...continuation.n.keys()].length ? [...continuation.y.values()].reduce((a, b) => a + b, 0) / [...continuation.n.values()].reduce((a, b) => a + b, 0) : 0.95;
  const continueRate = (state) => continuation.rate(`${cgpaBand(state.cgpa)}:${standing(state.passedCredits)}`, contGlobal, k);
  const otherRates = new Map([...other].map(([id, n]) => [id, n / otherStudents]));
  // Training terms with real history behind them (at least 20 students seen), not just calendar terms.
  const trainedTerms = [...observed.values()].filter((n) => n >= 20).length;
  // Cumulative lists for sampling; a cap seen in fewer than 20 weighted students gets no allowance.
  const allowance = new Map();
  for (const [cap, m] of aboveCap) {
    const total = [...m.values()].reduce((x, y) => x + y, 0);
    if (total < PREDICT_SETTINGS.minAllowanceStudents) continue;
    let acc = 0;
    allowance.set(cap, [...m].sort((x, y) => x[0] - y[0]).map(([extra, n]) => ({ extra, cum: (acc += n / total) })));
  }
  // Load lists for sampling: the cap-and-standing cell with 20+ weighted students, else the cap alone.
  const loadList = new Map();
  for (const [key, m] of loads) {
    const total = [...m.values()].reduce((x, y) => x + y, 0);
    if (total < PREDICT_SETTINGS.minAllowanceStudents) continue;
    let acc = 0;
    loadList.set(key, [...m].sort((x, y) => x[0] - y[0]).map(([credits, n]) => ({ credits, cum: (acc += n / total) })));
  }
  const loadFor = (cap, passedCredits) => loadList.get(`${cap}|${standing(passedCredits)}`) ?? loadList.get(`${cap}`) ?? null;
  return { choiceRate, boxRate, continueRate, shares, otherRates, allowance, loadFor, transitions: trainedTerms };
}

/** Pass model for in-progress courses: logit(p) = logit(course pass rate) + beta * (CGPA - course mean CGPA). */
function trainPass(data, gradesThrough) {
  const byCourse = new Map();
  const byLevel = new Map();
  const rows = [];
  for (const student of data.students) {
    const all = data.byStudent.get(student.student_id) ?? [];
    const orders = [...new Set(all.filter((a) => a.term_order <= gradesThrough).map((a) => a.term_order))];
    for (const order of orders) {
      const cgpa = calculateCgpa(all.filter((a) => a.term_order < order));
      for (const a of all) {
        if (a.term_order !== order || !["passed", "failed", "withdrawn"].includes(a.attempt_state)) continue;
        const pass = a.attempt_state === "passed";
        const c = byCourse.get(a.course_id) ?? byCourse.set(a.course_id, { n: 0, y: 0, cg: 0, cn: 0, wp: 0 }).get(a.course_id);
        c.n += 1; c.y += pass ? 1 : 0;
        if (String(a.letter ?? "").trim().toUpperCase() === "WP") c.wp += 1;
        if (cgpa != null) { c.cg += cgpa; c.cn += 1; }
        const l = byLevel.get(level(a.code)) ?? byLevel.set(level(a.code), { n: 0, y: 0 }).get(level(a.code));
        l.n += 1; l.y += pass ? 1 : 0;
        if (cgpa != null) rows.push({ courseId: a.course_id, code: a.code, cgpa, pass });
      }
    }
  }
  const baseRate = (courseId, code) => {
    const c = byCourse.get(courseId);
    if (c && c.n >= PREDICT_SETTINGS.minPassAttempts) return clampP(c.y / c.n);
    const l = byLevel.get(level(code));
    return clampP(l && l.n ? l.y / l.n : 0.85);
  };
  const meanCgpa = (courseId) => { const c = byCourse.get(courseId); return c && c.cn ? c.cg / c.cn : 2.7; };
  // One-parameter Newton fit for beta, with the course rate as the offset.
  let beta = 0;
  for (let it = 0; it < 20; it++) {
    let g = 0, h = 1e-9;
    for (const r of rows) {
      const x = r.cgpa - meanCgpa(r.courseId);
      const p = sigmoid(logit(baseRate(r.courseId, r.code)) + beta * x);
      g += (p - (r.pass ? 1 : 0)) * x;
      h += p * (1 - p) * x * x;
    }
    beta -= g / h;
  }
  // Of the attempts that did not pass, the share that were WP (whole department when a course has few).
  const wpAll = [...byCourse.values()].reduce((t, c) => t + c.wp, 0) / Math.max(1, [...byCourse.values()].reduce((t, c) => t + c.n - c.y, 0));
  const wpShare = (courseId) => { const c = byCourse.get(courseId); return c && c.n - c.y >= 10 ? c.wp / (c.n - c.y) : wpAll; };
  return { wpShare, passProb: (courseId, code, cgpa) => sigmoid(logit(baseRate(courseId, code)) + beta * ((cgpa ?? meanCgpa(courseId)) - meanCgpa(courseId))), beta };
}

// ---- prediction ----------------------------------------------------------------------------------------------------

export const SOURCES = ["on_plan", "behind", "ahead", "retake", "grade_improvement", "outside_prerequisites", "above_cap_exceptions", "after_wp", "elective_box", "other_courses", "new_intake"];
const sizeGroup = (mean) => (mean < 15 ? "small" : mean < 60 ? "medium" : "large");

/** Per starter, what the starters of the most recent same-season cohorts (before knownThrough) took in their first term. */
function starterRates(data, target, knownThrough) {
  const firstTerm = new Map();
  for (const [sid, list] of data.byStudent) if (list.length) firstTerm.set(sid, list[0].term_order);
  const cohorts = data.terms.filter((x) => x.term_type === target.term_type && x.order <= knownThrough)
    .map((x) => ({ x, ids: [...firstTerm].filter(([, o]) => o === x.order).map(([sid]) => sid) }))
    .filter((c) => c.ids.length >= 20).slice(-2);
  const seats = new Map();
  let students = 0;
  for (const [i, c] of cohorts.entries()) {
    const w = 0.5 ** (cohorts.length - 1 - i);
    students += w * c.ids.length;
    for (const sid of c.ids) for (const a of data.byStudent.get(sid)) if (a.term_order === c.x.order) seats.set(a.course_id, (seats.get(a.course_id) ?? 0) + w);
  }
  return students ? new Map([...seats].map(([id, n]) => [id, n / students])) : new Map();
}
const sourceOf = (c) => (c.kind === "retake" || c.kind === "retake_wp" ? "retake" : c.kind === "repeat" ? "grade_improvement" : c.kind === "out" ? "outside_prerequisites"
  : c.kind === "out_wp" ? "after_wp"
  : c.lag < 0 ? "behind" : c.lag > 0 ? "ahead" : "on_plan");

/**
 * Predicts seats per course for `target`. Grades are known for terms up to `gradesThrough`; registrations are known up
 * to `knownThrough` (in-progress courses are those in between). Returns per course: mean, the draws (for percentiles)
 * and the mean seats by source.
 */
export function predictTerm(data, { target, gradesThrough, knownThrough, draws = PREDICT_SETTINGS.draws, seed = PREDICT_SETTINGS.seed, includeOutside = true, recencyDecay, applyCap = true, passShift = 0, calibrate = PREDICT_SETTINGS.calibrate, calibrationRounds = PREDICT_SETTINGS.calibrationRounds, ratioFloor = PREDICT_SETTINGS.ratioFloor, smallFloor = PREDICT_SETTINGS.smallFloor, includeAboveCap = true, markedOffered = null, ratios = null, intake = 0, widen = true, offeringList = null, useTrackShares = false, loadTopUp = PREDICT_SETTINGS.loadTopUp, genEdGroup = PREDICT_SETTINGS.genEdGroup, realTiming = PREDICT_SETTINGS.realTiming, trainFrom = null, trainThrough = null }) {
  const t = { ...target, order: orderOf(target) };
  const ctx = { knownThrough, offered: new Map(), recencyDecay, trackShares: useTrackShares, genEdGroup, trainFrom, trainThrough, timing: realTiming ? realTimingOf(data, knownThrough) : null };
  const learnedUpTo = learnedThrough(ctx);
  // Level check on the last known term: predict R from what was known before it, compare with R's registrations by
  // source, and scale this term's rates by the ratio (students take more courses each year than past rates say).
  const ratio = ratios ?? (calibrate ? calibrationRatios(data, { knownThrough: learnedUpTo, recencyDecay, applyCap, rounds: calibrationRounds, ratioFloor, useTrackShares, loadTopUp, genEdGroup, realTiming, trainFrom, trainThrough }) : null);
  const scale = (source, p) => (ratio ? Math.min(0.99, p * (ratio[source] ?? 1)) : p);
  const model = train(data, ctx, t);
  // The coordinator's offering list for the target term, when given, replaces history (after training, which reads
  // past terms by their own history).
  if (offeringList) ctx.offered.list = { type: t.term_type, ids: new Set([...offeringList].map(String)) };
  // Courses marked as offered in this season are added to what history says; their rate comes from the course's other
  // season or from all courses of the same kind, since training saw no registration in this season.
  if (markedOffered?.length) ctx.offered.marked = { type: t.term_type, ids: new Set([...markedOffered].map(String)) };
  const pass = trainPass(data, trainThrough == null ? gradesThrough : Math.min(gradesThrough, trainThrough));
  const lastMain = [...data.terms].reverse().find((x) => x.order <= knownThrough && (t.term_type === "summer" ? x.term_type === "spring" : isMain(x)));
  const shares = useTrackShares ? trackShares(data, knownThrough) : null;
  const rand = mulberry32(seed);
  const courseIndex = new Map();
  const idx = (id) => courseIndex.get(id) ?? courseIndex.set(id, courseIndex.size).get(id);
  const perStudent = [];
  for (const student of data.students) {
    const all = (data.byStudent.get(student.student_id) ?? []).filter((a) => a.term_order <= knownThrough);
    if (!lastMain || !all.some((a) => a.term_order === lastMain.order)) continue;
    const known = all.filter((a) => a.term_order <= gradesThrough);
    const pending = all.filter((a) => a.term_order > gradesThrough);
    const templateId = templateFor(data, student, all);
    if (!templateId) continue;
    const studentPos = position(planningPosition(all, t).study_year, t.term_type);
    // Track shares: a student with no track course who has not reached the track years yet gets, in each draw, the
    // track that earlier cohorts chose (see trackShares), and that track's sheet.
    const alts = shares && studentPos <= TRACK_DECISION_POSITION && !trackOf(all)
      ? shares.list.map((x) => ({ ...x, templateId: templateFor(data, student, all, x.track) })).filter((x) => x.templateId)
      : null;
    const baseCgpa = calculateCgpa(known);
    const limits = data.limitsByBylaw.get(student.bylaw_id) ?? [];
    const regular = countRegularSemestersBeforeTarget(all, t);
    perStudent.push({
      student, templateId, alts, studentPos, known, regular, limits,
      pending: pending.map((a) => ({ ...a, p: sigmoid(logit(clampP(pass.passProb(a.course_id, a.code, baseCgpa))) + passShift), wp: pass.wpShare(a.course_id) })),
      cache: new Map(),
    });
  }
  // One student's options for one pattern of in-progress outcomes (cached: most draws repeat a pattern).
  const optionsFor = (s, mask, templateId = s.templateId) => {
    const cacheKey = `${mask}|${templateId}`;
    if (s.cache.has(cacheKey)) return s.cache.get(cacheKey);
    // mask: bit i set = passed; bit i + 15 set = did not pass with a WP (withdrawn by the ruling).
    const resolved = [...s.known, ...s.pending.map((a, i) => (mask & (1 << i) ? { ...a, attempt_state: "passed" }
      : mask & (1 << (i + 15)) ? { ...a, attempt_state: "withdrawn", letter: "WP" } : { ...a, attempt_state: "failed", letter: "F" }))];
    const state = stateOf(resolved);
    const out = { graduated: Number(s.student.graduation_credits) - state.passedCredits <= 0 };
    if (!out.graduated) {
      const cand = candidatesFor(data, ctx, s.student, templateId, state, t, s.studentPos);
      out.continueP = model.continueRate(state);
      out.items = [
        ...cand.courses.filter((c) => includeOutside || (c.kind !== "out" && c.kind !== "out_wp")).map((c) => ({ ...c, p: scale(sourceOf(c), model.choiceRate(c)), course: idx(c.courseId), source: sourceOf(c) })),
        ...cand.boxes.map((b) => ({ ...b, p: scale("elective_box", model.boxRate(b)), source: "elective_box" })),
      ].sort((a, b) => a.position - b.position);
      out.remaining = Number(s.student.graduation_credits) - state.passedCredits;
      out.cgpa = state.cgpa;
      out.passedCredits = state.passedCredits;
      out.passed = state.passed;
    }
    s.cache.set(cacheKey, out);
    return out;
  };
  // Pool course shares (same season, newer picks weigh more), as cumulative lists for sampling.
  const poolPick = new Map();
  for (const [poolId, m] of model.shares) {
    const list = [...m].filter(([id]) => offeredIn(data, ctx.offered, id, t.term_type, learnedUpTo + 1));
    const total = list.reduce((a, [, w]) => a + w, 0);
    if (!total) continue;
    let acc = 0;
    poolPick.set(poolId, list.map(([id, w]) => { acc += w / total; return { course: idx(id), id, cum: acc }; }));
  }
  // seats[course][draw]: one column per course, created when the course first appears in any draw.
  const seats = new Map();
  const sources = new Map();
  const add = (course, d, source) => {
    (seats.get(course) ?? seats.set(course, new Float64Array(draws)).get(course))[d] += 1;
    const key = `${course}|${source}`;
    sources.set(key, (sources.get(key) ?? 0) + 1);
  };
  // Other courses: offered ones only; their count per draw is a binomial over the students who continue.
  const others = [...model.otherRates].filter(([id]) => offeredIn(data, ctx.offered, id, t.term_type, learnedUpTo + 1)).map(([id, r]) => ({ course: idx(id), r: scale("other_courses", r) }));
  const normal = () => { const u = Math.max(rand(), 1e-12); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };
  for (let d = 0; d < draws; d++) {
    let continuing = 0;
    for (const s of perStudent) {
      let mask = 0;
      for (let i = 0; i < s.pending.length && i < 15; i++) {
        if (rand() < s.pending[i].p) mask |= 1 << i;
        else if (rand() < s.pending[i].wp) mask |= 1 << (i + 15);
      }
      let tid = s.templateId;
      if (s.alts?.length) { const r = rand(); tid = (s.alts.find((x) => r <= x.cum) ?? s.alts[s.alts.length - 1]).templateId; }
      const o = optionsFor(s, mask, tid);
      if (o.graduated || rand() >= o.continueP) continue;
      continuing += 1;
      let chosen = o.items.filter((it) => rand() < it.p);
      let chosenCredits = chosen.reduce((a, it) => a + it.credits, 0);
      if (loadTopUp && applyCap && o.remaining > chosenCredits) {
        const base = matchCreditLimit({ limits: s.limits, bylawCode: s.student.bylaw_code, termType: t.term_type, cgpa: o.cgpa,
          regularSemesters: s.regular, firstSemester: false, graduating: false }).maximum;
        const list = base != null ? model.loadFor(base, o.passedCredits) : null;
        if (list) {
          const r = rand();
          const target = Math.min(base, (list.find((x) => r <= x.cum) ?? list[list.length - 1]).credits);
          if (chosenCredits < target) {
            const picked = new Set(chosen);
            for (const it of [...o.items].filter((x) => !picked.has(x) && x.kind !== "repeat").sort((a, b) => b.p - a.p)) {
              if (chosenCredits + it.credits > target) continue;
              chosen.push(it);
              chosenCredits += it.credits;
            }
            chosen = chosen.sort((a, b) => a.position - b.position);
          }
        }
      }
      // Graduating allowance: a student whose remaining credits fit in this term takes them all (no cap).
      const cap = !applyCap || o.remaining <= chosenCredits ? null : matchCreditLimit({ limits: s.limits, bylawCode: s.student.bylaw_code,
        termType: t.term_type, cgpa: o.cgpa, regularSemesters: s.regular, firstSemester: false, graduating: false }).maximum;
      // Registering above the cap happens (council exceptions, swaps after a withdrawal): a student who wants more than
      // the cap gets, with the learned chance, a few credits above it, and those seats are their own source.
      let room = cap;
      if (includeAboveCap && cap != null && chosenCredits > cap) {
        const list = model.allowance.get(cap);
        if (list) { const r = rand(); room = cap + (list.find((x) => r <= x.cum) ?? list[list.length - 1]).extra; }
      }
      let load = 0;
      const taken = genEdGroup ? new Set() : null;
      for (const it of chosen) {
        if (room != null && load + it.credits > room) continue;
        const aboveBase = cap != null && load + it.credits > cap;
        let course = it.course;
        if (it.source === "elective_box") {
          const list = poolPick.get(it.poolId);
          if (!list) continue;
          if (genEdGroup) {
            // Never a course the student passed or already takes this term: draw among the rest by their shares.
            const open = list.filter((x) => !o.passed.has(x.id) && !taken.has(x.course) && !chosen.some((c) => c.course === x.course))
              .map((x) => ({ ...x, w: x.cum - (list[list.indexOf(x) - 1]?.cum ?? 0) }));
            const total = open.reduce((a, x) => a + x.w, 0);
            if (!total) continue;
            let r = rand() * total;
            course = (open.find((x) => (r -= x.w) <= 0) ?? open[open.length - 1]).course;
            taken.add(course);
          } else {
            const r = rand();
            course = (list.find((x) => r <= x.cum) ?? list[list.length - 1]).course;
          }
        }
        load += it.credits;
        add(course, d, aboveBase ? "above_cap_exceptions" : it.source);
      }
    }
    for (const { course, r } of others) {
      const n = Math.max(0, Math.round(continuing * r + Math.sqrt(continuing * r * (1 - r)) * normal()));
      for (let i = 0; i < n; i++) add(course, d, "other_courses");
    }
  }
  const ids = [...courseIndex.keys()];
  const result = new Map();
  for (const [id, i] of courseIndex) {
    const values = seats.get(i) ?? new Float64Array(draws);
    const mean = values.reduce((a, b) => a + b, 0) / draws;
    const bySource = Object.fromEntries(SOURCES.map((src) => [src, (sources.get(`${i}|${src}`) ?? 0) / draws]));
    result.set(id, { mean, values, bySource });
  }
  // New starters in the target term (an input, e.g. from admissions): count x what the last starters of this season
  // registered in their first term, per starter. Added to every draw as a fixed amount (source "new_intake").
  if (intake > 0) {
    for (const [id, rate] of starterRates(data, t, learnedUpTo)) {
      const extra = intake * rate;
      const entry = result.get(id) ?? { mean: 0, values: new Float64Array(draws), bySource: Object.fromEntries(SOURCES.map((x) => [x, 0])) };
      entry.values = entry.values.map((v) => v + extra);
      entry.mean += extra;
      entry.bySource.new_intake = extra;
      result.set(id, entry);
    }
  }
  // Range, part 2 (v5 section 9): the draws only carry the in-progress and choice randomness. Each course's draws are
  // widened by the per-course errors of this same method on the last two known terms (backcast), by size group.
  const residuals = widen ? backcastResiduals(data, { knownThrough: learnedUpTo, recencyDecay, applyCap, calibrationRounds, ratioFloor, useTrackShares, loadTopUp, genEdGroup, realTiming, trainFrom, trainThrough }) : null;
  if (residuals) {
    for (const entry of result.values()) {
      const list = residuals[sizeGroup(entry.mean)];
      if (!list?.length) { entry.widened = entry.values; continue; }
      // Same scale the residuals were measured on: (seats + 2) x ratio - 2, so a course expected near 0 can still be seen.
      entry.widened = entry.values.map((v) => Math.max(0, (v + 2) * list[Math.floor(rand() * list.length)] - 2));
    }
  }
  if (widen && smallFloor > 0) {
    const poisson = (lambda) => { const limit = Math.exp(-lambda); let n = 0; for (let p = rand(); p > limit; p *= rand()) n += 1; return n; };
    for (const entry of result.values()) if (sizeGroup(entry.mean) === "small") entry.widened = (entry.widened ?? entry.values).map((v) => v + poisson(smallFloor));
  }
  return { courses: result, students: perStudent.length, beta: pass.beta, trainingTerms: model.transitions, courseIds: ids, trackShares: shares, undecided: perStudent.filter((x) => x.alts).length };
}

/**
 * Ratios actual / predicted per source on R, the last main term with registrations: R is predicted from the data before
 * it (grades of the term before R hidden, as now), and R's registrations are classified by source with the real
 * outcomes. Each ratio is shrunk toward 1 (20 pseudo-seats) and kept within 0.5-2.
 */
function calibrationRatios(data, { knownThrough, recencyDecay, applyCap, rounds = 1, ratioFloor = PREDICT_SETTINGS.ratioFloor, useTrackShares = false, loadTopUp = PREDICT_SETTINGS.loadTopUp, genEdGroup = PREDICT_SETTINGS.genEdGroup, realTiming = PREDICT_SETTINGS.realTiming, trainFrom = null, trainThrough = null }) {
  const R = [...data.terms].reverse().find((x) => x.order <= knownThrough && isMain(x));
  const P = R && previousMain(data, R.order);
  const G = P && [...data.terms].reverse().find((x) => x.order < P.order);
  if (!G) return null;
  const ctx = { knownThrough: P.order, offered: new Map(), genEdGroup, trainFrom, trainThrough, timing: realTiming ? realTimingOf(data, P.order) : null };
  const actual = {};
  const inP = new Set();
  for (const student of data.students) {
    const all = data.byStudent.get(student.student_id) ?? [];
    if (!all.some((a) => a.term_order === P.order)) continue;
    inP.add(student.student_id);
    const before = all.filter((a) => a.term_order <= P.order);
    // With track shares, R's seats are classified on the sheet of the track the student had chosen by R (the same rule
    // training uses), not on General for every undecided student, or on-plan and box ratios pull against each other.
    const templateId = templateFor(data, student, before, useTrackShares ? trackOf(all.filter((a) => a.term_order <= R.order)) ?? "general" : null);
    if (!templateId) continue;
    const state = stateOf(before);
    const cand = candidatesFor(data, ctx, student, templateId, state, R, position(planningPosition(before, R).study_year, R.term_type));
    const byId = new Map(cand.courses.map((c) => [c.courseId, c]));
    const boxMembers = new Set(cand.boxes.flatMap((b) => [...membersOf(data, ctx, b.poolId)]));
    for (const a of all) {
      if (a.term_order !== R.order) continue;
      const c = byId.get(a.course_id);
      const k = c ? sourceOf(c) : boxMembers.has(a.course_id) ? "elective_box" : "other_courses";
      actual[k] = (actual[k] ?? 0) + 1;
    }
  }
  // Round 1 scales each source's rates by actual / predicted on R. Rates near 1 cannot grow and the credit cap trims
  // what is added, so one ratio recovers only part of the gap (2024-2025 tuning terms: 1.06 applied, 1.18-1.27 needed).
  // Further rounds predict R again with the ratios so far and multiply by the leftover gap, measured through the same
  // ceiling and cap. Cumulative ratios stay within 0.5-2 for one round, 0.5-4 for more.
  const cap = rounds > 1 ? 4 : 2;
  let out = null;
  for (let round = 0; round < rounds; round++) {
    const p = predictTerm(data, { target: R, gradesThrough: G.order, knownThrough: P.order, draws: 100, recencyDecay, applyCap, calibrate: false, ratios: out, widen: false, useTrackShares, loadTopUp, genEdGroup, realTiming, trainFrom, trainThrough });
    const predicted = {};
    for (const c of p.courses.values()) for (const [k, v] of Object.entries(c.bySource)) predicted[k] = (predicted[k] ?? 0) + v;
    const next = {};
    for (const k of SOURCES) next[k] = Math.min(cap, Math.max(ratioFloor, (out?.[k] ?? 1) * ((actual[k] ?? 0) + 20) / ((predicted[k] ?? 0) + 20)));
    out = next;
  }
  return out;
}

/**
 * Backcast: the last two main terms with registrations, each predicted by this same method from the data before it
 * (level check included, its starters as the intake input), against what was registered. Returns actual / predicted
 * per course, by size group; a course's draws are later multiplied by one of these at random.
 */
function backcastResiduals(data, { knownThrough, recencyDecay, applyCap, calibrationRounds, ratioFloor, useTrackShares = false, loadTopUp = PREDICT_SETTINGS.loadTopUp, genEdGroup = PREDICT_SETTINGS.genEdGroup, realTiming = PREDICT_SETTINGS.realTiming, trainFrom = null, trainThrough = null }) {
  const out = { small: [], medium: [], large: [] };
  const mains = data.terms.filter((x) => x.order <= knownThrough && isMain(x)).slice(-2);
  for (const M of mains) {
    const P = previousMain(data, M.order);
    const G = P && [...data.terms].reverse().find((x) => x.order < P.order);
    if (!G) continue;
    const starters = new Set([...data.byStudent].filter(([, l]) => l.length && l[0].term_order === M.order).map(([sid]) => sid));
    const r = predictTerm(data, { target: M, gradesThrough: G.order, knownThrough: P.order, draws: 100, recencyDecay, applyCap, calibrationRounds, ratioFloor, widen: false, intake: starters.size, useTrackShares, loadTopUp, genEdGroup, realTiming, trainFrom, trainThrough });
    const seats = new Map();
    for (const [sid, list] of data.byStudent) {
      const counted = starters.has(sid) || list.some((a) => a.term_order === P.order);
      if (counted) for (const a of list) if (a.term_order === M.order) seats.set(a.course_id, (seats.get(a.course_id) ?? 0) + 1);
    }
    for (const id of new Set([...seats.keys(), ...r.courses.keys()])) {
      const pred = r.courses.get(id)?.mean ?? 0;
      if (pred < 1) continue;
      out[sizeGroup(pred)].push(Math.min(4, Math.max(0.25, ((seats.get(id) ?? 0) + 2) / (pred + 2))));
    }
  }
  return out;
}

/** q-th quantile (0..1) of numbers. */
export function quantile(values, q) {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return 0;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
}

// For scripts that diagnose the model (backtest only).
export const internals = { candidatesFor, stateOf, templateFor, train, position, offeredIn, realTimingOf };

/**
 * The same data without any registration in `fromOrder` or later (grades and registrations both). Used to prove that a
 * forecast reads nothing from its target term: predicting on this copy must give exactly the same numbers.
 */
export function withoutTermsFrom(data, fromOrder) {
  const byStudent = new Map([...data.byStudent].map(([sid, list]) => [sid, list.filter((a) => a.term_order < fromOrder)]));
  const seatsByCourse = new Map([...data.seatsByCourse].map(([id, list]) => [id, list.filter((x) => x.order < fromOrder)]));
  return { ...data, byStudent, seatsByCourse };
}

// ---- run entry point -----------------------------------------------------------------------------------------------

const nextMainAfter = (term) => (term.term_type === "fall" ? orderOf({ academic_year: term.academic_year + 1, term_type: "spring" }) : orderOf({ academic_year: term.academic_year, term_type: "fall" }));

/**
 * The prediction for one forecast run, or null when it does not apply. It applies when the target is the term right
 * after the newest registrations (the next regular term after the last one with registrations, or the summer after a
 * spring): the population is the students enrolled in that last regular term. A target further ahead would skip a term
 * nobody has registered for yet, so the run keeps the rules-only result there.
 * Grades after the cutoff are never read: those attempts are in progress and drawn pass/fail (gradesThrough = cutoff).
 * Per course: mean (the headcount), p80 (sizes the sections) and low/high (10th/90th percentile), all three on the draws
 * widened by the method's errors on the last two known terms (as in scripts/forecast-v5-backtest.js), and mean seats by source.
 */
export async function predictForRun(db, { target, cutoffOrder, intake = 0, includeOutside = true, includeAboveCap = true, markedOffered = [], draws = PREDICT_SETTINGS.draws, seed = PREDICT_SETTINGS.seed, minTrainingTerms = PREDICT_SETTINGS.minTrainingTerms, useTrackShares = false, loadTopUp = PREDICT_SETTINGS.loadTopUp, genEdGroup = PREDICT_SETTINGS.genEdGroup, realTiming = PREDICT_SETTINGS.realTiming, trainFrom = null, trainThrough = null, data: preloaded = null }) {
  const data = preloaded ?? await loadPredictData(db);
  const targetOrder = orderOf(target);
  let knownThrough = -1;
  for (const list of data.byStudent.values()) for (const a of list) if (a.term_order < targetOrder && a.term_order > knownThrough) knownThrough = a.term_order;
  if (knownThrough < 0 || cutoffOrder > knownThrough) return null;
  const lastMain = [...data.terms].reverse().find((x) => x.order <= knownThrough && isMain(x));
  if (!lastMain) return null;
  const next = target.term_type === "summer" ? (lastMain.term_type === "spring" && lastMain.academic_year === target.academic_year ? targetOrder : null) : nextMainAfter(lastMain);
  if (next !== targetOrder) return null;
  // A term whose grades are still blank ("active") is not final, even when the coordinator picks it as the cutoff:
  // its courses have no outcome yet, so they are drawn pass/fail like any in-progress course. Taking them as final
  // left students "owing" courses they are enrolled in and failing every prerequisite they are taking (Spring 2027,
  // cutoff Fall 2026: CSCI 315 237 -> 56 seats, CSCI 311 and 313 about 200 "behind" seats each).
  let firstBlank = Infinity;
  for (const list of data.byStudent.values()) for (const a of list) if (a.attempt_state === "active" && a.term_order < firstBlank) firstBlank = a.term_order;
  const gradesThrough = Math.min(cutoffOrder, firstBlank - 1);
  const gradesTerm = [...data.terms].reverse().find((x) => x.order <= gradesThrough);
  const p = predictTerm(data, { target, gradesThrough, knownThrough, draws, seed, intake, includeOutside, includeAboveCap, markedOffered, useTrackShares, loadTopUp, genEdGroup, realTiming, trainFrom, trainThrough });
  // Too little history to learn from (a fresh database, the test fixtures): the rules decide instead.
  if (!p.students || p.trainingTerms < minTrainingTerms) return null;
  const courses = new Map();
  for (const [id, c] of p.courses) {
    const spread = c.widened ?? c.values;
    // The widened draws are not centred on the mean, so keep the range and P80 from falling below it.
    courses.set(String(id), {
      mean: c.mean,
      p70: Math.max(c.mean, quantile(spread, 0.7)),
      p80: Math.max(c.mean, quantile(spread, 0.8)),
      low: Math.min(c.mean, quantile(spread, 0.1)),
      high: Math.max(c.mean, quantile(spread, 0.9)),
      bySource: c.bySource,
    });
    // Any level of the widened distribution, for sizing studies (backtest --dump); not enumerable, so never stored or compared.
    Object.defineProperty(courses.get(String(id)), "at", { value: (q) => Math.max(q >= 0.5 ? c.mean : 0, quantile(spread, q)) });
  }
  return { courses, trackShares: p.trackShares, undecided: p.undecided, students: p.students, knownThrough, lastMainOrder: lastMain.order, draws, seed, includeOutside, includeAboveCap, markedOffered, gradesThrough, gradesTerm, cutoffMoved: gradesThrough < cutoffOrder };
}
