// Backtest of the predictive forecast (core logic v5) against the four targets of docs/forecast-core-logic-v5.md.
// Read only: it loads the data once and, for each target term T, hides everything after the main term before T (R) and
// the grades of R itself, exactly as a real Spring 2027 run sees Fall 2026 (registered, no grades).
//
//   BACKTEST_DATABASE_URL=postgres://.../grad_backtest node scripts/forecast-v5-backtest.js [--terms 2023-fall,...] [--draws 1000] [--out f.json]
//
// Default (official since 2026-12-20): go through predictForRun, the code a real run uses. For each T it opens a
// transaction, deletes every later term, blanks R's grades (as a coordinator sees the newest term) and rolls back.
// A term where a real run keeps the rules and learned mix (too little history) is skipped. The older mode, which
// calls predictTerm directly and hides grades its own way, is --legacy: it could not see a bug in the shipped path
// (2026-12-20, a cutoff term with blank grades), so do not quote its numbers.
//
// Targets: (1) error at least 40% below "same season last year" on every registered course, (2) P80 sections within
// one for 90% of courses, (3) actual <= P80 in 75-85% of courses, (4) bias within +-10% on the modelled population.
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const url = process.env.BACKTEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_backtest")) throw new Error("Set BACKTEST_DATABASE_URL to a database whose name ends in _backtest");
process.env.DATABASE_URL = url;
const { values: args } = parseArgs({
  options: {
    terms: { type: "string", default: "2023-fall,2024-spring,2024-fall,2025-spring,2025-fall,2026-spring,2026-fall" },
    draws: { type: "string" },
    out: { type: "string" },
    top: { type: "string", default: "6" },
    "no-outside": { type: "boolean", default: false },
    "no-above-cap": { type: "boolean", default: false }, // leave out registrations above the credit cap (council exceptions)
    decay: { type: "string" },
    misses: { type: "boolean", default: false },
    "offered-min": { type: "string" }, "offered-share": { type: "string" }, "offered-recent": { type: "string" }, // tune the offered-in-a-season rule
    zeros: { type: "boolean", default: false }, // courses with 5+ registrations and a forecast under 0.5: why the season rule dropped them
    // Offering list: prior = courses with at least --list-min CS registrations in the same season a year before T (known
    // before the term); actual = the same count in T itself (after the fact, an upper bound); none = history rule only.
    list: { type: "string", default: "none" }, // none matches a real run (no list is given); prior was worse (0.303 vs 0.287)
    "list-min": { type: "string", default: "5" },
    legacy: { type: "boolean", default: false }, // the old predictTerm mode, not the path real runs use
    "leak-check": { type: "boolean", default: false }, // also predict with T and later deleted; numbers must not change
    "no-cap": { type: "boolean", default: false },
    dump: { type: "string" },
    "train-from": { type: "string" }, // first term the model learns from, e.g. 2016-fall (default: PREDICT_SETTINGS.firstTrainingOrder)
    "train-through": { type: "string" }, // freeze the model: learn from terms up to this one only, e.g. 2024-summer (fixed train/test split) // per-course levels of the distribution, for the sizing study
    "real-timing": { type: "boolean", default: false }, // real course timing experiment (PREDICT_SETTINGS.realTiming)
    "gen-ed-group": { type: "boolean", default: false }, // general-education group experiment (PREDICT_SETTINGS.genEdGroup)
    "top-up": { type: "boolean", default: false }, // load top-up experiment (PREDICT_SETTINGS.loadTopUp), production path only
    "no-calibrate": { type: "boolean", default: false },
    "no-intake": { type: "boolean", default: false },
    "pass-shift": { type: "string", default: "0" },
    floor: { type: "string" }, // lowest level-check ratio per source (default from PREDICT_SETTINGS)
    "small-floor": { type: "string" }, // Poisson seats added to small forecasts' range
    rounds: { type: "string" }, // calibration rounds (default from PREDICT_SETTINGS)
  },
});
const { pool } = await import("../src/config/db.js");
const { loadPredictData, predictTerm, predictForRun, quantile, withoutTermsFrom, PREDICT_SETTINGS, internals, setOfferedRule } = await import("../src/services/forecastPredict.service.js");

const data = await loadPredictData(pool);
const codeOf = (id) => data.courses.get(id)?.code ?? id;
if (args["offered-min"] || args["offered-share"] || args["offered-recent"]) setOfferedRule({ minOfferedSeats: Number(args["offered-min"] ?? PREDICT_SETTINGS.minOfferedSeats), minOfferedShare: Number(args["offered-share"] ?? PREDICT_SETTINGS.minOfferedShare), recentSeasonSeats: Number(args["offered-recent"] ?? PREDICT_SETTINGS.recentSeasonSeats) });
const capOf = (id) => data.lecture.byCourse.get(id) ?? data.lecture.default;
const results = [];
const dump = [];
function offeredList(order, min) {
  const n = new Map();
  for (const l of data.byStudent.values()) for (const a of l) if (a.term_order === order) n.set(a.course_id, (n.get(a.course_id) ?? 0) + 1);
  return new Set([...n].filter(([, c]) => c >= min).map(([id]) => id));
}

// Fixed train/test split: term labels to orders (year * 10 + spring 1, summer 2, fall 3).
const orderOfLabel = (label) => { const [y, t] = label.split("-"); return Number(y) * 10 + { spring: 1, summer: 2, fall: 3 }[t]; };
const split = { ...(args["train-from"] ? { trainFrom: orderOfLabel(args["train-from"]) } : {}), ...(args["train-through"] ? { trainThrough: orderOfLabel(args["train-through"]) } : {}) };
if (args["train-from"] || args["train-through"]) console.log(`Training window: ${args["train-from"] ?? "default start (Fall 2022)"} to ${args["train-through"] ?? "the term before each test term (rolling)"}`);
for (const label of args.terms.split(",")) {
  const [year, type] = label.split("-");
  const target = data.terms.find((t) => String(t.academic_year) === year && t.term_type === type);
  const R = [...data.terms].reverse().find((t) => t.order < target.order && (type === "summer" ? t.term_type === "spring" : t.term_type !== "summer"));
  const gradesThrough = [...data.terms].reverse().find((t) => t.order < R.order).order;
  const started = Date.now();
  const list = { prior: () => offeredList(target.order - 10, Number(args["list-min"])), actual: () => offeredList(target.order, Number(args["list-min"])), none: () => null }[args.list]();
  // New starters of T as the admissions input (their count only; what they take is learned from earlier starters). A real
  // run defaults to 0, so --no-intake gives the numbers a coordinator gets without entering an intake.
  const intake = args["no-intake"] ? 0 : [...data.byStudent.values()].filter((l) => l.length && l[0].term_order === target.order).length;
  const options = { target, gradesThrough, knownThrough: R.order, draws: args.draws ? Number(args.draws) : PREDICT_SETTINGS.draws, includeOutside: !args["no-outside"], includeAboveCap: !args["no-above-cap"], ...(args.decay ? { recencyDecay: Number(args.decay) } : {}), applyCap: !args["no-cap"], passShift: Number(args["pass-shift"]), calibrate: !args["no-calibrate"], ...(args.rounds ? { calibrationRounds: Number(args.rounds) } : {}), ...(args.floor ? { ratioFloor: Number(args.floor) } : {}), ...(args["small-floor"] ? { smallFloor: Number(args["small-floor"]) } : {}), offeringList: list, intake };
  let p;
  if (!args.legacy) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const later = data.terms.filter((x) => x.order > R.order).map((x) => x.id);
      await client.query("DELETE FROM enrollment WHERE academic_term_id = ANY($1::bigint[])", [later]);
      await client.query("UPDATE enrollment SET attempt_state = 'active', letter = NULL WHERE academic_term_id = $1", [R.id]);
      p = await predictForRun(client, { target: { academic_year: target.academic_year, term_type: target.term_type }, cutoffOrder: R.order, intake, draws: options.draws, includeOutside: options.includeOutside, includeAboveCap: options.includeAboveCap, ...(args["top-up"] ? { loadTopUp: true } : {}), ...(args["gen-ed-group"] ? { genEdGroup: true } : {}), ...(args["real-timing"] ? { realTiming: true } : {}), ...split });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    if (!p) {
      console.log(`${label.padEnd(12)} not a prediction run: a real run keeps the rules and learned mix here (too little history); skipped`);
      continue;
    }
  } else p = predictTerm(data, options);
  const seconds = (Date.now() - started) / 1000;
  if (args["leak-check"] && args.legacy) {
    const blind = predictTerm(withoutTermsFrom(data, target.order), options);
    const diff = [...new Set([...p.courses.keys(), ...blind.courses.keys()])]
      .filter((id) => Math.abs((p.courses.get(id)?.mean ?? 0) - (blind.courses.get(id)?.mean ?? 0)) > 1e-9);
    console.log(`  leak check ${label}: ${diff.length ? `FAILED, ${diff.length} courses differ (${diff.slice(0, 5).map(codeOf).join(", ")})` : "passed (T and later deleted, same numbers)"}`);
    if (diff.length) process.exitCode = 1;
  }

  // Actual: every CS registration in T; the modelled population = students enrolled in R.
  const inR = new Set();
  const actualAll = new Map();
  const actualPop = new Map();
  for (const s of data.students) {
    const list = data.byStudent.get(s.student_id) ?? [];
    if (list.some((a) => a.term_order === R.order)) inR.add(s.student_id);
  }
  for (const [sid, list] of data.byStudent) for (const a of list) {
    if (a.term_order !== target.order) continue;
    actualAll.set(a.course_id, (actualAll.get(a.course_id) ?? 0) + 1);
    const starter = !args["no-intake"] && data.byStudent.get(sid)[0].term_order === target.order;
    if (inR.has(sid) || starter) actualPop.set(a.course_id, (actualPop.get(a.course_id) ?? 0) + 1);
  }
  const lastYear = new Map();
  for (const list of data.byStudent.values()) for (const a of list) if (a.term_order === target.order - 10) lastYear.set(a.course_id, (lastYear.get(a.course_id) ?? 0) + 1);

  const ids = new Set([...actualAll.keys(), ...[...p.courses].filter(([, c]) => c.mean >= 0.5).map(([id]) => id)]);
  let abs = 0, absBase = 0, sumAct = 0, sumPred = 0, sumPop = 0, sumPredAll = 0;
  let secN = 0, within = 0, exact = 0, withinMid = 0, covN = 0, covered = 0, covListN = 0, coveredList = 0;
  const rows = [];
  for (const id of ids) {
    const c = p.courses.get(id);
    const mean = c?.mean ?? 0;
    const p80 = c ? (!args.legacy ? c.p80 : quantile(c.widened ?? c.values, 0.8)) : 0;
    const act = actualAll.get(id) ?? 0;
    abs += Math.abs(mean - act); absBase += Math.abs((lastYear.get(id) ?? 0) - act); sumAct += act; sumPredAll += mean;
    sumPred += mean; sumPop += actualPop.get(id) ?? 0;
    const cap = capOf(id);
    const [s80, sMid, sAct] = [Math.ceil(p80 / cap), Math.ceil(mean / cap), Math.ceil(act / cap)];
    if (s80 || sAct) { secN++; within += Math.abs(s80 - sAct) <= 1; exact += s80 === sAct; withinMid += Math.abs(sMid - sAct) <= 1; }
    if (act > 0 || mean >= 1) {
      covN++; covered += act <= p80;
      if (!list || list.has(id)) { covListN++; coveredList += act <= p80; }
      if (args.misses && act > p80) console.log(`      miss ${codeOf(id).padEnd(9)} mean ${mean.toFixed(1).padStart(6)} P80 ${p80.toFixed(1).padStart(6)} actual ${act}`);
    }
    if (args.zeros && act >= 5 && mean < 0.5) {
      const seats = (data.seatsByCourse.get(id) ?? []).filter((x) => x.order < R.order + 1);
      const inType = seats.filter((x) => x.type === type).length;
      const recent = seats.filter((x) => x.type === type && x.order >= R.order + 1 - 20).length;
      console.log(`      zero ${codeOf(id).padEnd(9)} actual ${String(act).padStart(3)} (pop ${actualPop.get(id) ?? 0})  seats before: ${type} ${inType} of ${seats.length} (${seats.length ? Math.round(100 * inType / seats.length) : 0}%), recent ${type} ${recent}  offered by the rule: ${internals.offeredIn(data, new Map(), id, type, R.order + 1)}`);
    }
    if (args.dump) dump.push({ term: label, id, code: codeOf(id), size: cap, act, mean, q: Object.fromEntries([0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9].map((x) => [x, c?.at ? c.at(x) : mean])) });
    rows.push({ id, code: codeOf(id), mean, p80, act, pop: actualPop.get(id) ?? 0, lastYear: lastYear.get(id) ?? 0, bySource: c?.bySource });
  }
  const r = {
    label, seconds, students: p.students, beta: p.beta, trainingTerms: p.trainingTerms,
    wape: abs / sumAct, baseline: absBase / sumAct, gain: 1 - abs / absBase,
    sectionsWithin1: within / secN, sectionsExact: exact / secN, sectionsWithin1Mid: withinMid / secN,
    p80Coverage: covered / covN, p80CoverageListed: coveredList / covListN, biasPop: (sumPred - sumPop) / sumPop, biasAll: (sumPredAll - sumAct) / sumAct,
    predicted: sumPred, actual: sumAct, actualPop: sumPop,
    worst: rows.sort((a, b) => Math.abs(b.mean - b.act) - Math.abs(a.mean - a.act)).slice(0, Number(args.top)),
  };
  results.push(r);
  const f = (x) => x.toFixed(3);
  console.log(`${label.padEnd(12)} WAPE ${f(r.wape)} base ${f(r.baseline)} gain ${(r.gain * 100).toFixed(0)}%  sec±1 P80 ${f(r.sectionsWithin1)} mid ${f(r.sectionsWithin1Mid)} exact ${f(r.sectionsExact)}  P80cov ${f(r.p80Coverage)} listed ${f(r.p80CoverageListed)}  bias pop ${f(r.biasPop)} all ${f(r.biasAll)}  pred ${r.predicted.toFixed(0)} pop ${r.actualPop} all ${r.actual}  n ${r.students} beta ${r.beta?.toFixed(2) ?? "-"} train ${r.trainingTerms ?? "-"} ${r.seconds.toFixed(1)}s`);
  // General-education group (no-track pools with accepted substitutes): course-level error and the group total.
  const genEd = new Set([...data.groupPools.values()].flatMap((m) => [...m]));
  const g = rows.filter((x) => genEd.has(x.id));
  const gAct = g.reduce((a, x) => a + x.act, 0), gPred = g.reduce((a, x) => a + x.mean, 0);
  r.genEdWape = gAct ? g.reduce((a, x) => a + Math.abs(x.mean - x.act), 0) / gAct : null;
  r.genEdTotal = gAct ? (gPred - gAct) / gAct : null;
  console.log(`    gen-ed group: ${g.map((x) => `${x.code} ${x.mean.toFixed(0)}/${x.act}`).join(", ")}  course WAPE ${r.genEdWape?.toFixed(3)}  total ${gPred.toFixed(0)}/${gAct} (${(100 * r.genEdTotal).toFixed(1)}%)`);
  for (const w of r.worst) console.log(`    ${w.code.padEnd(9)} pred ${w.mean.toFixed(0).padStart(4)} (P80 ${w.p80.toFixed(0)}) actual ${w.act} (pop ${w.pop}) last-year ${w.lastYear}`);
}
console.log(`\nSettings: list ${args.list}${args.list === "none" ? "" : ` (>= ${args["list-min"]} CS registrations)`}, intake ${args["no-intake"] ? "0 (as a real run without input)" : "actual starters of T"}. Every measure is on all courses with a CS registration in T or a forecast of at least 0.5; the baseline on the same courses and registrations.`);
const mean = (k) => results.reduce((a, r) => a + r[k], 0) / results.length;
console.log(`\nMEAN (${results.length} terms)  WAPE ${mean("wape").toFixed(3)}  baseline ${mean("baseline").toFixed(3)}  gain ${(100 * (1 - mean("wape") / mean("baseline"))).toFixed(0)}%  sections±1 P80 ${mean("sectionsWithin1").toFixed(3)}  P80 coverage ${mean("p80Coverage").toFixed(3)} listed ${mean("p80CoverageListed").toFixed(3)}  bias pop ${mean("biasPop").toFixed(3)} all ${mean("biasAll").toFixed(3)}`);
console.log(`GEN-ED GROUP  course WAPE ${mean("genEdWape").toFixed(3)}  total error ${(100 * mean("genEdTotal")).toFixed(1)}%`);
const ok = (b) => (b ? "MET" : "not met");
console.log(`TARGETS  1 gain>=40%: ${ok(1 - mean("wape") / mean("baseline") >= 0.4)}  2 sections>=90%: ${ok(mean("sectionsWithin1") >= 0.9)}  3 coverage 75-85% (all courses): ${ok(mean("p80Coverage") >= 0.75 && mean("p80Coverage") <= 0.85)}  4 |bias|<=10% (all registrations): ${ok(Math.abs(mean("biasAll")) <= 0.1)} (enrolled-last-term population: ${ok(Math.abs(mean("biasPop")) <= 0.1)})`);
if (args.dump) await writeFile(args.dump, JSON.stringify(dump));
if (args.out) await writeFile(args.out, JSON.stringify(results.map((r) => ({ ...r, worst: r.worst.map(({ bySource, ...w }) => ({ ...w, bySource })) })), null, 2));
await pool.end();
