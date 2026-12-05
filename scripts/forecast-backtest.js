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
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const url = process.env.BACKTEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_backtest")) {
  throw new Error("Set BACKTEST_DATABASE_URL to a disposable database whose name ends in _backtest");
}
process.env.DATABASE_URL = url;

const { values: args } = parseArgs({
  options: {
    tune: { type: "string", default: "2024-fall,2025-spring,2025-fall" },
    holdout: { type: "string", default: "2026-spring,2026-fall" },
    top: { type: "string", default: "5" },
    out: { type: "string" },
  },
});

const { pool } = await import("../src/config/db.js");
const { createForecastRun } = await import("../src/services/forecastRulesEngine.service.js");

const ORDER = { spring: 1, summer: 2, fall: 3 };
const key = (t) => t.academic_year * 10 + ORDER[t.term_type];

const { rows: [{ db }] } = await pool.query("SELECT current_database() AS db");
if (!db.endsWith("_backtest")) throw new Error(`refusing to run on ${db}`);

const { rows: terms } = await pool.query("SELECT id::int AS id, academic_year, term_type FROM academic_term");
const sorted = [...terms].sort((a, b) => key(a) - key(b));

async function replay(label) {
  const [year, type] = label.split("-");
  const target = terms.find((t) => String(t.academic_year) === year && t.term_type === type);
  if (!target) throw new Error(`unknown term ${label}`);
  const cutoff = [...sorted].reverse().find((t) => key(t) < key(target));
  const run = await createForecastRun({ targetTermId: target.id, informationCutoffTermId: cutoff.id });
  try {
    const { rows: forecast } = await pool.query(
      `SELECT f.course_id, f.predicted_headcount::float AS forecast, c.code
         FROM offering_forecast f JOIN course c ON c.id = f.course_id WHERE f.forecast_run_id = $1`,
      [run.forecast_run_id],
    );
    const { rows: actual } = await pool.query(
      `SELECT e.course_id, count(*)::int AS n
         FROM enrollment e
         JOIN student s ON s.id = e.student_id AND s.status = 'active'
         JOIN program p ON p.id = s.program_id AND p.code = 'CS'
        WHERE e.academic_term_id = $1 GROUP BY 1`,
      [target.id],
    );
    const registered = new Map(actual.map((r) => [String(r.course_id), r.n]));
    let forecastSum = 0;
    let registeredOnForecast = 0;
    let absError = 0;
    const courses = forecast.map((r) => {
      const reg = registered.get(String(r.course_id)) ?? 0;
      forecastSum += r.forecast;
      registeredOnForecast += reg;
      absError += Math.abs(r.forecast - reg);
      return { code: r.code, forecast: r.forecast, registered: reg };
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
        `  WAPE ${fmt(r.wape)}  WAPE-all ${fmt(r.wapeAll)}  bias ${fmt(r.bias)}`,
    );
    for (const c of r.worst) console.log(`      ${c.code.padEnd(10)} ${c.forecast.toFixed(0).padStart(4)} vs ${c.registered}`);
  }
  if (groups[name].length) {
    console.log(
      `  MEAN         WAPE ${fmt(mean(groups[name], "wape"))}  WAPE-all ${fmt(mean(groups[name], "wapeAll"))}  bias ${fmt(mean(groups[name], "bias"))}`,
    );
  }
}
if (args.out) await writeFile(args.out, JSON.stringify({ database: db, date: new Date().toISOString(), groups }, null, 2));
await pool.end();
