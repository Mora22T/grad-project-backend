// Intake check: how close is "expected intake" to what a real starting cohort registered for?
// Leave-one-cohort-out on a disposable copy of the real data:
//
//   BACKTEST_DATABASE_URL=postgres://.../grad_backtest ACTUAL_DATABASE_URL=postgres://.../grad_project \
//     npm run forecast:intake-check -- --cohort 2024-fall
//
// The cohort's students are deleted from the _backtest copy (so the adherence figures never saw them), its real
// size is entered as expected intake, and for each later term the intake's contribution (run with intake minus run
// without) is compared with what the cohort really registered (read from ACTUAL_DATABASE_URL, read only).
// Restore the copy before checking another cohort. Regression measure, not an accuracy claim: the cohort size is
// taken from the data, which a coordinator would only estimate.
import { parseArgs } from "node:util";
import pg from "pg";

const url = process.env.BACKTEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_backtest")) throw new Error("Set BACKTEST_DATABASE_URL to a database ending in _backtest");
if (!process.env.ACTUAL_DATABASE_URL) throw new Error("Set ACTUAL_DATABASE_URL (read only)");
process.env.DATABASE_URL = url;
const { values: args } = parseArgs({ options: { cohort: { type: "string" }, terms: { type: "string", default: "6" } } });
const [cy, ct] = (args.cohort ?? "").split("-");
if (!cy || !["fall", "spring"].includes(ct)) throw new Error("--cohort needs YYYY-fall or YYYY-spring");

const { pool } = await import("../src/config/db.js");
const { createForecastRun } = await import("../src/services/forecastRulesEngine.service.js");
const actual = new pg.Pool({ connectionString: process.env.ACTUAL_DATABASE_URL });
const ORDER = { spring: 1, summer: 2, fall: 3 };
const key = (t) => t.academic_year * 10 + ORDER[t.term_type];
const FIRST = `(SELECT min(t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END)
                  FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id WHERE e.student_id = s.id)`;
const cohortOrder = Number(cy) * 10 + ORDER[ct];
const cohortSql = `SELECT s.id FROM student s JOIN program p ON p.id = s.program_id AND p.code = 'CS' WHERE s.status = 'active' AND ${FIRST} = $1`;

const { rows: members } = await actual.query(cohortSql, [cohortOrder]);
if (!members.length) throw new Error("no such cohort");
const ids = members.map((r) => r.id);
const cohortSize = ids.length;
console.log(`cohort ${args.cohort}: ${ids.length} CS students (later starters are removed from the copy too)`);

// What the cohort really registered, per term and course (from the real data, read only).
const { rows: seats } = await actual.query(
  `SELECT e.academic_term_id::int AS term_id, c.code, count(*)::int AS n FROM enrollment e JOIN course c ON c.id = e.course_id
    WHERE e.student_id = ANY($1::bigint[]) GROUP BY 1, 2`, [ids]);
await actual.end();

// Take the cohort out of the copy, and every CS student who started after it, so the data ends just before the cohort
// (the situation a run for a later term is in).
const later = await pool.query(`SELECT s.id FROM student s JOIN program p ON p.id = s.program_id AND p.code = 'CS' WHERE ${FIRST} >= $1`, [cohortOrder]);
ids.length = 0;
ids.push(...later.rows.map((r) => r.id));
for (const [table, col] of [["forecast_line", "student_id"], ["enrollment", "student_id"], ["advisor_assignment", "student_id"]]) {
  await pool.query(`DELETE FROM ${table} WHERE ${col} = ANY($1::bigint[])`, [ids]).catch(() => {});
}
const users = "SELECT id FROM app_user WHERE student_id = ANY($1::bigint[])";
for (const t of ["notification", "audit_event", "user_session"]) {
  await pool.query(`DELETE FROM ${t} WHERE ${t === "audit_event" ? "actor_user_id" : "user_id"} IN (${users})`, [ids]).catch(() => {});
}
await pool.query("DELETE FROM app_user WHERE student_id = ANY($1::bigint[])", [ids]);
await pool.query("DELETE FROM student WHERE id = ANY($1::bigint[])", [ids]);

const { rows: terms } = await pool.query("SELECT id::int AS id, academic_year, term_type FROM academic_term");
const sorted = [...terms].sort((a, b) => key(a) - key(b));
const start = sorted.find((t) => key(t) === cohortOrder);
const targets = sorted.filter((t) => key(t) >= cohortOrder && key(t) <= 20263 && t.term_type !== "summer").slice(0, Number(args.terms));

async function courseTotals(runId) {
  const { rows } = await pool.query(
    "SELECT c.code, f.predicted_headcount::float AS h FROM offering_forecast f JOIN course c ON c.id = f.course_id WHERE f.forecast_run_id = $1", [runId]);
  await pool.query("DELETE FROM forecast_line WHERE offering_forecast_id IN (SELECT id FROM offering_forecast WHERE forecast_run_id = $1)", [runId]);
  await pool.query("DELETE FROM offering_forecast WHERE forecast_run_id = $1", [runId]);
  await pool.query("DELETE FROM forecast_run_intake WHERE forecast_run_id = $1", [runId]);
  await pool.query("DELETE FROM forecast_pool_line WHERE forecast_run_id = $1", [runId]);
  return new Map(rows.map((r) => [r.code, r.h]));
}

console.log("target        added  registered(all)  registered(sheet courses)  WAPE-sheet  bias-sheet  share-of-all");
for (const target of targets) {
  const cutoff = [...sorted].reverse().find((t) => key(t) < key(target));
  const body = { targetTermId: target.id, informationCutoffTermId: cutoff.id };
  const without = await courseTotals((await createForecastRun(body)).forecast_run_id);
  const withIntake = await courseTotals((await createForecastRun({ ...body, expectedIntake: [{ termId: start.id, count: cohortSize, bylaw: "old_cs" }] })).forecast_run_id);
  const real = new Map(seats.filter((s) => s.term_id === target.id).map((s) => [s.code, s.n]));
  let added = 0, onForecast = 0, onSheet = 0, abs = 0;
  for (const [code, h] of withIntake) {
    const add = h - (without.get(code) ?? 0);
    const reg = real.get(code) ?? 0;
    onForecast += reg;
    if (add > 0.001) { added += add; onSheet += reg; abs += Math.abs(add - reg); }
  }
  console.log(`${target.term_type}-${target.academic_year}`.padEnd(13) + added.toFixed(0).padStart(6) + String(onForecast).padStart(16) +
    String(onSheet).padStart(26) + (abs / onSheet).toFixed(3).padStart(12) + ((added - onSheet) / onSheet).toFixed(3).padStart(12) +
    (onSheet / onForecast).toFixed(2).padStart(14));
}
await pool.end();
