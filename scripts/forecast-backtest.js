// Forecast backtest: replays past terms through the engine and scores each run against the registrations
// the extract already holds for that term. Run it before and after any engine or seed change.
//
//   BACKTEST_DATABASE_URL=postgres://.../grad_backtest npm run forecast:backtest
//   ... npm run forecast:backtest -- --tune 2024-fall,2025-spring,2025-fall --holdout 2026-spring,2026-fall --out result.json
//
// The database name must end in `_backtest` (a disposable copy of the real data, migrated and seeded):
// every replay stores a run and this script deletes it again, and the real database is never touched.
// Held-out evaluation: --tune terms are the ones a change may be tuned on; --holdout terms are only looked at
// after a change is fixed. Report both means; a gain that shows only on the tune terms is not a gain.
// Limits: track and paths are inferred from the whole history, so replays are slightly optimistic. These are
// regression measures, not accuracy claims (BRIEF section 7).
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const url = process.env.BACKTEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_backtest")) {
  throw new Error("Set BACKTEST_DATABASE_URL to a disposable database whose name ends in _backtest");
}
process.env.DATABASE_URL = url;

const { values: args } = parseArgs({
  options: {
    tune: { type: "string", default: "2023-spring,2023-fall,2024-spring,2024-fall,2025-spring,2025-fall" },
    holdout: { type: "string", default: "2026-spring,2026-fall" },
    top: { type: "string", default: "5" },
    out: { type: "string" },
    // Future-term mode: the term before the target has no grades yet, as for Spring 2027 (cutoff Summer 2026).
    lag: { type: "boolean", default: false },
    // Same, but the blank term is the cutoff itself (Spring 2027 with cutoff Fall 2026).
    "blank-cutoff": { type: "boolean", default: false },
    // Track and paths are inferred again per replay from courses up to the cutoff (no look at the future). --leaky
    // keeps the values the import inferred from the whole history, as the older numbers in the brief did.
    leaky: { type: "boolean", default: false },
    // Score the learned model (forecastModel.service.js) on the same courses instead of the rules engine.
    learned: { type: "boolean", default: false },
    // With --learned: weight of the learned model in a blend with the rules engine (1 = learned only).
    blend: { type: "string", default: "1" },
    // With --learned: weight past terms (same season 1, other season --other-season, times --decay per year back).
    decay: { type: "string", default: "1" },
    "other-season": { type: "string", default: "1" },
    // Turn engine parts off to compare: fallback.
    without: { type: "string", default: "" },
    // Share of the learned prediction inside the run (the engine default when not given; 0 = rules only).
    "learned-weight": { type: "string" },
  },
});

const { pool } = await import("../src/config/db.js");
const { createForecastRun } = await import("../src/services/forecastRulesEngine.service.js");
const { learnedDemand, loadModelData } = await import("../src/services/forecastModel.service.js");

const ORDER = { spring: 1, summer: 2, fall: 3 };
const key = (t) => t.academic_year * 10 + ORDER[t.term_type];

const { rows: [{ db }] } = await pool.query("SELECT current_database() AS db");
if (!db.endsWith("_backtest")) throw new Error(`refusing to run on ${db}`);

const { rows: terms } = await pool.query("SELECT id::int AS id, academic_year, term_type FROM academic_term");
const sorted = [...terms].sort((a, b) => key(a) - key(b));

// Sections are what the coordinator opens. Courses with a lecture class size only; a course nobody forecast and
// nobody registered for (0 and 0) is left out. exact = same count, within1 = off by at most one section.
function sectionScore(courses) {
  const rows = courses.filter((c) => c.size && c.sections != null && (c.sections > 0 || c.actualSections > 0));
  const diff = rows.map((c) => c.sections - c.actualSections);
  const n = rows.length || 1;
  return {
    courses: rows.length,
    exact: diff.filter((d) => d === 0).length / n,
    within1: diff.filter((d) => Math.abs(d) <= 1).length / n,
    meanAbs: diff.reduce((t, d) => t + Math.abs(d), 0) / n,
    forecastSections: rows.reduce((t, c) => t + c.sections, 0),
    actualSections: rows.reduce((t, c) => t + c.actualSections, 0),
  };
}

// Pool boxes (electives, general education) have no per-course demand, so the reliable number is the total per box.
// Forecast: the run's pool line. Registered: seats of CS students in the box's member courses that are NOT a named
// course on the student's own sheet for that term type (a named course is not a pick from the box). Baseline: what
// summing the member courses' own forecasts gives. Approximation: "named" means named anywhere on the sheet for that term type.
async function poolScore(runId, target, courseForecasts) {
  const [{ rows: lines }, { rows: members }, { rows: students }, { rows: slots }, { rows: seatRows }, { rows: names }] = await Promise.all([
    pool.query("SELECT l.elective_pool_id::text AS id, p.name, l.predicted_headcount::float AS h FROM forecast_pool_line l JOIN elective_pool p ON p.id = l.elective_pool_id WHERE l.forecast_run_id = $1", [runId]),
    pool.query("SELECT elective_pool_id::text AS id, course_id::text AS course_id FROM elective_pool_course"),
    pool.query(await readFile(new URL("../db/queries/forecast_students.sql", import.meta.url), "utf8")),
    pool.query("SELECT plan_template_id::text AS t, course_id::text AS c FROM plan_slot WHERE course_id IS NOT NULL AND term_type = $1", [target.term_type]),
    pool.query(`SELECT e.student_id::text AS s, e.course_id::text AS c FROM enrollment e JOIN student st ON st.id = e.student_id AND st.status = 'active'
                  JOIN program p ON p.id = st.program_id AND p.code = 'CS' WHERE e.academic_term_id = $1`, [target.id]),
    pool.query("SELECT id::text AS id, code FROM course"),
  ]);
  const named = new Map();
  for (const r of slots) (named.get(r.t) ?? named.set(r.t, new Set()).get(r.t)).add(r.c);
  const templateOf = new Map(students.map((r) => [String(r.student_id), String(r.plan_template_id)]));
  const byPool = new Map();
  for (const m of members) (byPool.get(m.id) ?? byPool.set(m.id, new Set()).get(m.id)).add(m.course_id);
  const code = new Map(names.map((r) => [r.id, r.code]));
  const courseForecast = new Map(courseForecasts.map((r) => [String(r.course_id), r.forecast]));
  return lines.map((line) => {
    const set = byPool.get(line.id) ?? new Set();
    const picks = seatRows.filter((r) => set.has(r.c) && !(named.get(templateOf.get(r.s))?.has(r.c))).length;
    const summed = [...set].reduce((t, c) => t + (courseForecast.get(c) ?? 0), 0);
    const seats = seatRows.filter((r) => set.has(r.c)).length;
    return { pool: line.name, forecast: line.h, registered: picks, sumOfCourses: summed, seats, withBox: summed + line.h, members: [...set].map((c) => code.get(c)).length };
  });
}

// Track and English / math path as the import infers them, but only from courses up to the cutoff (load_students.sql
// step 4b, on the loaded course codes). Old-bylaw CS students only; the original values are restored after the run.
async function inferAsOf(cutoffOrder) {
  await pool.query("CREATE TABLE IF NOT EXISTS bt_student_paths AS SELECT id, track_id, english_path, math_path FROM student");
  await pool.query(
    `WITH seen AS (
       SELECT e.student_id, c.code FROM enrollment e JOIN course c ON c.id = e.course_id JOIN academic_term t ON t.id = e.academic_term_id
        WHERE (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END) <= $1),
     inferred AS (
       SELECT s.id,
              CASE WHEN bool_or(seen.code IN ('CSCI 451','CSCI 452','CSCI 455','CSCI 456','CSCI 457','CSCI 458','CSCI 459'))
                    AND bool_or(seen.code IN ('CSCI 461','CSCI 462','CSCI 464','CSCI 465','CSCI 467','CSCI 469')) THEN 'general'
                   WHEN bool_or(seen.code IN ('CSCI 451','CSCI 452','CSCI 455','CSCI 456','CSCI 457','CSCI 458','CSCI 459')) THEN 'media'
                   WHEN bool_or(seen.code IN ('CSCI 461','CSCI 462','CSCI 464','CSCI 465','CSCI 467','CSCI 469')) THEN 'big_data' END AS track,
              CASE WHEN bool_or(seen.code = 'ENGL 001') THEN 'intensive' WHEN bool_or(seen.code IN ('ENGL 101', 'ENGL 102')) THEN 'english_1' END AS english,
              CASE WHEN bool_or(seen.code = 'MATH 100') THEN 'precalculus' WHEN bool_or(seen.code = 'MATH 111') THEN 'calculus_1' END AS math
         FROM student s JOIN program p ON p.id = s.program_id AND p.code = 'CS' JOIN bylaw b ON b.id = s.bylaw_id AND b.code = 'old_cs'
         LEFT JOIN seen ON seen.student_id = s.id GROUP BY s.id)
     UPDATE student s SET track_id = tr.id, english_path = i.english, math_path = i.math
       FROM inferred i LEFT JOIN track tr ON tr.code = i.track
      WHERE s.id = i.id AND (tr.id IS NULL OR tr.program_id = s.program_id)`,
    [cutoffOrder],
  );
}
// Students who had not started yet at the target term are not students then: set aside for the replay (the extract
// holds today's students, so without this a 2023 replay counts the 2024 intake as enrolled).
// Starters of the target term itself too (2026-12-20): a real run knows them only if the coordinator enters an intake.
// Before, they stayed in, so replays of a starter term (Fall 2023, Fall 2024) knew the intake and looked better.
async function setAsideLaterStarters(targetOrder) {
  await pool.query("CREATE TABLE IF NOT EXISTS bt_student_status AS SELECT id, status FROM student");
  await pool.query(
    `UPDATE student s SET status = 'transferred' WHERE s.status = 'active' AND
       (SELECT min(t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END)
          FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id WHERE e.student_id = s.id) >= $1`,
    [targetOrder],
  );
}
async function restoreStatus() {
  await pool.query("UPDATE student s SET status = b.status FROM bt_student_status b WHERE b.id = s.id");
}
async function restorePaths() {
  await pool.query("UPDATE student s SET track_id = b.track_id, english_path = b.english_path, math_path = b.math_path FROM bt_student_paths b WHERE b.id = s.id");
}

// Naive baselines on the same courses: last year's seats in the same term type, and the same scaled by how many CS
// students were enrolled in the regular term before the target against the one before last year's term.
async function baselines(target, courseIds) {
  const lastYear = terms.find((t) => t.academic_year === target.academic_year - 1 && t.term_type === target.term_type);
  if (!lastYear) return null;
  const seats = async (termId) => new Map((await pool.query(
    `SELECT e.course_id::text AS c, count(*)::int AS n FROM enrollment e JOIN student s ON s.id = e.student_id AND s.status = 'active'
       JOIN program p ON p.id = s.program_id AND p.code = 'CS' WHERE e.academic_term_id = $1 GROUP BY 1`, [termId])).rows.map((r) => [r.c, r.n]));
  const prevRegular = (term) => [...sorted].reverse().find((t) => key(t) < key(term) && t.term_type !== "summer");
  const enrolled = async (term) => term ? Number((await pool.query(
    `SELECT count(DISTINCT e.student_id)::int AS n FROM enrollment e JOIN student s ON s.id = e.student_id AND s.status = 'active'
       JOIN program p ON p.id = s.program_id AND p.code = 'CS' WHERE e.academic_term_id = $1`, [term.id])).rows[0].n) : 0;
  const last = await seats(lastYear.id);
  const now = await enrolled(prevRegular(target));
  const then = await enrolled(prevRegular(lastYear));
  const scale = then ? now / then : 1;
  return new Map(courseIds.map((id) => [String(id), { lastYear: last.get(String(id)) ?? 0, scaled: (last.get(String(id)) ?? 0) * scale }]));
}

async function replay(label) {
  const [year, type] = label.split("-");
  const target = terms.find((t) => String(t.academic_year) === year && t.term_type === type);
  if (!target) throw new Error(`unknown term ${label}`);
  const before = [...sorted].reverse().filter((t) => key(t) < key(target));
  // --lag: skip the regular (non-summer) term just before the target, so its grades stay unseen.
  const blankTerm = args.lag || args["blank-cutoff"];
  const blank = blankTerm ? before.find((t) => t.term_type !== "summer") : null;
  const cutoff = args["blank-cutoff"] ? blank : args.lag ? before.find((t) => key(t) < key(blank)) : before[0];
  // --lag: blank the skipped term's grades (disposable copy), as Fall 2026 is blank for a Spring 2027 run.
  if (blankTerm) {
    await pool.query("DROP TABLE IF EXISTS bt_enrollment_state");
    await pool.query("CREATE TABLE bt_enrollment_state AS SELECT id, attempt_state FROM enrollment WHERE academic_term_id = $1", [blank.id]);
    await pool.query("UPDATE enrollment SET attempt_state = 'active' WHERE academic_term_id = $1", [blank.id]);
  }
  if (!args.leaky) await inferAsOf(key(cutoff));
  await setAsideLaterStarters(key(target));
  let run;
  let learned = null;
  try {
    run = await createForecastRun({ targetTermId: target.id, informationCutoffTermId: cutoff.id,
      fallback: !args.without.split(",").includes("fallback"),
      // --without predict keeps the rules-and-learned mix where a run would otherwise be a v5 prediction run.
      predict: !args.without.split(",").includes("predict"),
      // --learned mixes outside the run below, so the run itself is rules only then.
      ...(args.learned ? { learnedWeight: 0 } : args["learned-weight"] != null ? { learnedWeight: Number(args["learned-weight"]) } : {}) });
    if (args.learned) learned = learnedDemand(await loadModelData(pool), target, cutoff, { decay: Number(args.decay), otherSeason: Number(args["other-season"]) });
  } finally {
    if (blankTerm) {
      await pool.query("UPDATE enrollment e SET attempt_state = b.attempt_state FROM bt_enrollment_state b WHERE b.id = e.id");
      await pool.query("DROP TABLE bt_enrollment_state");
    }
  }
  try {
    const { rows: forecast } = await pool.query(
      `SELECT f.course_id, f.predicted_headcount::float AS forecast, c.code,
              f.lecture_class_size AS size, f.implied_lecture_sections AS sections
         FROM offering_forecast f JOIN course c ON c.id = f.course_id WHERE f.forecast_run_id = $1`,
      [run.forecast_run_id],
    );
    if (learned) {
      const w = Number(args.blend);
      for (const r of forecast) {
        r.forecast = w * (learned.byCourse.get(String(r.course_id)) ?? 0) + (1 - w) * Number(r.forecast);
        r.sections = r.size ? Math.ceil(r.forecast / r.size) : r.sections;
      }
      // Courses only the learned model predicts get a row too (scored like any other; no class size).
      const have = new Set(forecast.map((r) => String(r.course_id)));
      const extra = [...learned.byCourse].filter(([id, h]) => !have.has(id) && h > 0);
      const codes = new Map((await pool.query("SELECT id::text AS id, code FROM course WHERE id = ANY($1::bigint[])", [extra.map(([id]) => id)])).rows.map((r) => [r.id, r.code]));
      for (const [id, h] of extra) forecast.push({ course_id: id, code: codes.get(id) ?? id, forecast: w * h, size: null, sections: null });
    }
    const { rows: actual } = await pool.query(
      `SELECT e.course_id, count(*)::int AS n
         FROM enrollment e
         JOIN student s ON s.id = e.student_id AND s.status = 'active'
         JOIN program p ON p.id = s.program_id AND p.code = 'CS'
        WHERE e.academic_term_id = $1 GROUP BY 1`,
      [target.id],
    );
    const registered = new Map(actual.map((r) => [String(r.course_id), r.n]));
    const pools = await poolScore(run.forecast_run_id, target, forecast);
    const base = await baselines(target, forecast.map((r) => r.course_id));
    const baseWape = (field) => {
      if (!base) return null;
      let abs = 0, reg = 0;
      for (const r of forecast) { const n = registered.get(String(r.course_id)) ?? 0; abs += Math.abs(base.get(String(r.course_id))[field] - n); reg += n; }
      return reg ? abs / reg : null;
    };
    let forecastSum = 0;
    let registeredOnForecast = 0;
    let absError = 0;
    const courses = forecast.map((r) => {
      const reg = registered.get(String(r.course_id)) ?? 0;
      forecastSum += r.forecast;
      registeredOnForecast += reg;
      absError += Math.abs(r.forecast - reg);
      // Sections the registrations would have needed with the same class size (lecture, the main section type).
      const actualSections = r.size ? Math.ceil(reg / r.size) : null;
      return { code: r.code, forecast: r.forecast, registered: reg, size: r.size, sections: r.sections, actualSections };
    });
    const registeredAll = actual.reduce((s, r) => s + r.n, 0);
    return {
      label,
      forecast: forecastSum,
      registered: registeredOnForecast,
      registeredAll,
      wape: registeredOnForecast ? absError / registeredOnForecast : null,
      wapeAll: registeredAll ? (absError + registeredAll - registeredOnForecast) / registeredAll : null,
      bias: registeredOnForecast ? (forecastSum - registeredOnForecast) / registeredOnForecast : null,
      sectionScore: sectionScore(courses),
      pools,
      baselineLastYear: baseWape("lastYear"),
      baselineScaled: baseWape("scaled"),
      all: args.out ? courses.map((c) => ({ ...c })) : undefined,
      worst: courses
        .sort((a, b) => Math.abs(b.forecast - b.registered) - Math.abs(a.forecast - a.registered))
        .slice(0, Number(args.top)),
    };
  } finally {
    await pool.query(
      "DELETE FROM forecast_line WHERE offering_forecast_id IN (SELECT id FROM offering_forecast WHERE forecast_run_id = $1)",
      [run.forecast_run_id],
    );
    await pool.query("DELETE FROM offering_forecast WHERE forecast_run_id = $1", [run.forecast_run_id]);
    await pool.query("DELETE FROM forecast_pool_line WHERE forecast_run_id = $1", [run.forecast_run_id]);
    await restoreStatus();
    if (!args.leaky) await restorePaths();
    await pool.query("DELETE FROM forecast_run_intake WHERE forecast_run_id = $1", [run.forecast_run_id]);
  }
}

const mean = (rows, field) => rows.reduce((s, r) => s + r[field], 0) / rows.length;
const fmt = (n) => n.toFixed(3);
const groups = {};
for (const [name, list] of [["tune", args.tune], ["holdout", args.holdout]]) {
  const labels = list.split(",").filter(Boolean);
  groups[name] = [];
  console.log(`\n${name.toUpperCase()} terms (${db})`);
  for (const label of labels) {
    const r = await replay(label);
    groups[name].push(r);
    console.log(
      `  ${label.padEnd(12)} forecast ${r.forecast.toFixed(0).padStart(5)}  registered ${String(r.registered).padStart(5)}` +
        `  WAPE ${fmt(r.wape)}  WAPE-all ${fmt(r.wapeAll)}  bias ${fmt(r.bias)}` +
        `  | last-year ${r.baselineLastYear == null ? "  -  " : fmt(r.baselineLastYear)} scaled ${r.baselineScaled == null ? "  -  " : fmt(r.baselineScaled)}` +
        `  sections ${r.sectionScore.forecastSections}/${r.sectionScore.actualSections} exact ${fmt(r.sectionScore.exact)} within1 ${fmt(r.sectionScore.within1)}`,
    );
    if (r.pools.length) {
      const reg = r.pools.reduce((t, x) => t + x.registered, 0) || 1;
      const err = (key) => r.pools.reduce((t, x) => t + Math.abs(x[key] - x.registered), 0) / reg;
      const all = r.pools.reduce((t, x) => t + x.seats, 0) || 1;
      const errAll = (key) => r.pools.reduce((t, x) => t + Math.abs(x[key] - x.seats), 0) / all;
      console.log(`      pool courses, all seats: courses alone WAPE ${fmt(errAll("sumOfCourses"))}  courses + box line WAPE ${fmt(errAll("withBox"))}`);
      console.log(`      pools: box total WAPE ${fmt(err("forecast"))}  sum-of-courses WAPE ${fmt(err("sumOfCourses"))}  (` +
        r.pools.map((x) => `${x.pool.replace(/ elective| technical/g, "")} ${x.forecast.toFixed(0)}/${x.sumOfCourses.toFixed(0)} vs ${x.registered}`).join("; ") + ")");
    }
    for (const c of r.worst) console.log(`      ${c.code.padEnd(10)} ${c.forecast.toFixed(0).padStart(4)} vs ${c.registered}`);
  }
  if (groups[name].length) {
    console.log(
      `  MEAN         WAPE ${fmt(mean(groups[name], "wape"))}  last-year ${fmt(mean(groups[name].filter((r) => r.baselineLastYear != null), "baselineLastYear"))}  WAPE-all ${fmt(mean(groups[name], "wapeAll"))}  bias ${fmt(mean(groups[name], "bias"))}`,
    );
  }
}
// Gate: the engine must beat both naive baselines on the mean over every replayed term, or the script fails.
const everyTerm = [...groups.tune, ...groups.holdout].filter((r) => r.baselineLastYear != null);
if (everyTerm.length) {
  const engine = mean(everyTerm, "wape");
  const lastYear = mean(everyTerm, "baselineLastYear");
  const scaled = mean(everyTerm, "baselineScaled");
  console.log(`\nALL TERMS (${everyTerm.length})  engine WAPE ${fmt(engine)}  last-year ${fmt(lastYear)}  scaled ${fmt(scaled)}`);
  if (engine >= Math.min(lastYear, scaled)) {
    console.log("GATE FAILED: the engine does not beat a naive baseline.");
    process.exitCode = 1;
  }
}
if (args.out) await writeFile(args.out, JSON.stringify({ database: db, date: new Date().toISOString(), groups }, null, 2));
await pool.end();
