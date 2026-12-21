import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  call,
  pool,
  sessionCookie,
  startServer,
  stopServer,
} from "./test-api-helpers.js";

const { hashPassword } = await import("../src/services/user.service.js");

// Runs the baseline forecast on the SYN-0001 fixtures (target fall 2026, cutoff spring 2026,
// the run db/fixtures/test/README.md suggests) and checks it against BRIEF §7.
const COORDINATOR = "zz_test_forecast_coord";
const STUDENT = "zz_test_forecast_student";
const PASSWORD = "forecast-pass-123";
const runIds = [];
const otherRunIds = []; // runs that the index-based tests below must not see
let cookie;
let studentCookie;
let target;
let cutoff;

async function cleanUp() {
  const ids = [...runIds, ...otherRunIds];
  if (ids.length) {
    await pool.query("DELETE FROM forecast_run_intake WHERE forecast_run_id = ANY($1::uuid[])", [ids]);
    await pool.query("DELETE FROM forecast_pool_line WHERE forecast_run_id = ANY($1::uuid[])", [ids]);
    await pool.query(
      `DELETE FROM forecast_line WHERE offering_forecast_id IN
         (SELECT id FROM offering_forecast WHERE forecast_run_id = ANY($1::uuid[]))`,
      [ids],
    );
    await pool.query(
      "DELETE FROM offering_forecast WHERE forecast_run_id = ANY($1::uuid[])",
      [ids],
    );
  }
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [
    [COORDINATOR, STUDENT],
  ]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [
    [COORDINATOR, STUDENT],
  ]);
}

const termId = (year, type) =>
  pool
    .query(
      "SELECT id::int AS id FROM academic_term WHERE academic_year = $1 AND term_type = $2",
      [year, type],
    )
    .then((r) => r.rows[0]?.id);

function run(body, as = cookie) {
  return call("POST", "/api/forecast-runs", { cookie: as, body });
}

before(async () => {
  await startServer();
  await cleanUp();
  target = await termId(2026, "fall");
  cutoff = await termId(2026, "spring");
  const syn = await pool.query(
    "SELECT count(*)::int AS n FROM student WHERE university_id LIKE 'SYN-%'",
  );
  assert.ok(
    target && cutoff && syn.rows[0].n > 0,
    "needs the SYN-0001 fixtures (db/fixtures/test)",
  );

  const hash = await hashPassword(PASSWORD);
  await pool.query(
    `INSERT INTO app_user (role, username, password_hash, full_name)
     VALUES ('coordinator', $1, $2, 'Dr. Forecast Coordinator')`,
    [COORDINATOR, hash],
  );
  const studentRow = (
    await pool.query(
      "SELECT id FROM student WHERE id NOT IN (SELECT student_id FROM app_user WHERE student_id IS NOT NULL) ORDER BY id LIMIT 1",
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO app_user (role, student_id, username, password_hash)
     VALUES ('student', $1, $2, $3)`,
    [studentRow.id, STUDENT, hash],
  );
  const login = (username) =>
    call("POST", "/api/auth/login", { body: { username, password: PASSWORD } });
  cookie = sessionCookie(await login(COORDINATOR));
  studentCookie = sessionCookie(await login(STUDENT));
});

after(async () => {
  await cleanUp();
  await stopServer();
});

test("forecast runs: coordinators only, strict body, cutoff before target", async () => {
  const body = { targetTermId: target, informationCutoffTermId: cutoff };
  assert.equal((await run(body, studentCookie)).status, 403);
  assert.equal(
    (await call("POST", "/api/forecast-runs", { body })).status,
    401,
  );
  assert.equal((await run({ ...body, userId: 1 })).status, 400);
  const reversed = await run({
    targetTermId: cutoff,
    informationCutoffTermId: target,
  });
  assert.equal(reversed.status, 400);
  assert.equal(reversed.json.error.code, "FORECAST_CUTOFF_NOT_BEFORE_TARGET");
});

test("a run follows the baseline rules and stores only rules 1-6 and unresolved pairs", async () => {
  const res = await run({
    targetTermId: target,
    informationCutoffTermId: cutoff,
  });
  assert.equal(res.status, 201);
  runIds.push(res.json.forecast_run_id);
  assert.equal(res.json.status, "completed");
  assert.equal(res.json.academic_term_id, target);
  assert.equal(res.json.information_cutoff_term_id, cutoff);
  // The fixtures hold too little history for the prediction (fewer than 2 same-season training terms), so the run is
  // the rules and learned mix (2026-12-20); the prediction itself is checked in the next test.
  assert.match(res.json.method_label, /^phase1-baseline v1; 50% learned prediction \(rules [\d.]+, prediction [\d.]+\)$/);
  assert.ok(res.json.course_count > 0);
  // SYN-0001 has no track (General sheet, 2026-12-05); SYN-0002 and -0003 have no English or math path and take
  // the standard path (2026-12-07). Every CS student has a sheet.
  assert.equal(res.json.students_without_template, 0);

  const note = await pool.query(
    `SELECT n.params, n.link FROM notification n JOIN app_user u ON u.id = n.user_id
      WHERE u.username = $1 AND n.type = 'forecast_ready'`,
    [COORDINATOR],
  );
  assert.equal(note.rows.length, 1);
  assert.equal(note.rows[0].params.run_id, res.json.forecast_run_id);
  assert.equal(note.rows[0].link, `/coordinator/forecast-runs/${res.json.forecast_run_id}`);

  const lines = await pool.query(
    `SELECT l.rule_number, l.is_unresolved, l.p FROM forecast_line l
       JOIN offering_forecast f ON f.id = l.offering_forecast_id
      WHERE f.forecast_run_id = $1`,
    [res.json.forecast_run_id],
  );
  assert.ok(lines.rows.length > 0);
  for (const line of lines.rows) {
    if (line.is_unresolved) {
      assert.equal(line.rule_number, null);
      assert.equal(line.p, null);
    } else {
      assert.ok(
        line.rule_number >= 1 && line.rule_number <= 6,
        `rule ${line.rule_number}`,
      );
    }
  }

  // Headcount mixes the rules' sum of the resolved p (the stored lines) with the learned prediction, 50/50 (2026-12-20);
  // the label holds both parts.
  const sums = await pool.query(
    `SELECT f.predicted_headcount, f.source_reference, f.headcount_p80,
            COALESCE(sum(l.p) FILTER (WHERE NOT l.is_unresolved AND NOT l.trimmed_by_cap), 0) AS p_sum
       FROM offering_forecast f
       LEFT JOIN forecast_line l ON l.offering_forecast_id = f.id
      WHERE f.forecast_run_id = $1
      GROUP BY f.id`,
    [res.json.forecast_run_id],
  );
  for (const row of sums.rows) {
    const [, rules, prediction] = row.source_reference.match(/rules ([\d.]+), prediction ([\d.]+)/);
    if (!row.source_reference.includes("fallback")) assert.ok(Math.abs(Number(rules) - Number(row.p_sum)) < 0.051, row.source_reference);
    assert.ok(Math.abs(Number(row.predicted_headcount) - (Number(rules) + Number(prediction)) / 2) < 0.051, row.source_reference);
    assert.equal(row.headcount_p80, null);
  }
});

test("prediction (v5): same seed same numbers, low <= mean <= P80 <= high, sources add up to the mean", async () => {
  const { predictForRun } = await import("../src/services/forecastPredict.service.js");
  // Target Fall 2026, cutoff Spring 2026 (order 2026 * 10 + 1), as the run tests above.
  const args = { target: { academic_year: 2026, term_type: "fall" }, cutoffOrder: 20261, draws: 200, minTrainingTerms: 0 };
  const one = await predictForRun(pool, args);
  const two = await predictForRun(pool, args);
  assert.ok(one && one.students > 0, "the fixtures have students enrolled in Spring 2026");
  assert.deepEqual([...two.courses], [...one.courses]);
  for (const [id, c] of one.courses) {
    assert.ok(c.low <= c.mean + 1e-9 && c.mean <= c.p70 + 1e-9 && c.p70 <= c.p80 + 1e-9 && c.p80 <= c.high + 1e-9, id);
    const sources = Object.values(c.bySource).reduce((sum, v) => sum + v, 0);
    assert.ok(Math.abs(sources - c.mean) < 1e-6, id);
  }
  // A target two terms after the newest registrations is not predicted.
  assert.equal(await predictForRun(pool, { ...args, target: { academic_year: 2027, term_type: "spring" } }), null);
});

test("prediction (v5) reads nothing from its target term: deleting that term and later ones changes no number", async () => {
  const { loadPredictData, predictTerm, withoutTermsFrom } = await import("../src/services/forecastPredict.service.js");
  const data = await loadPredictData(pool);
  const target = { academic_year: 2026, term_type: "spring" };
  const targetOrder = 20261;
  const orders = [...data.byStudent.values()].flatMap((list) => list.map((a) => a.term_order));
  assert.ok(orders.some((o) => o >= targetOrder), "the fixtures must hold registrations in the target term, or the test proves nothing");
  const knownThrough = Math.max(...orders.filter((o) => o < targetOrder));
  const options = { target, gradesThrough: knownThrough - 1, knownThrough, draws: 100 };
  const seen = predictTerm(data, options);
  const blind = predictTerm(withoutTermsFrom(data, targetOrder), options);
  assert.ok(seen.students > 0);
  assert.deepEqual(
    [...blind.courses].map(([id, c]) => [id, c.mean, [...c.values]]),
    [...seen.courses].map(([id, c]) => [id, c.mean, [...c.values]]),
  );
});

test("prediction (v5): a cutoff term with blank grades is treated as in progress, not as final", async () => {
  const { predictForRun } = await import("../src/services/forecastPredict.service.js");
  const args = { target: { academic_year: 2026, term_type: "fall" }, cutoffOrder: 20261, draws: 100, minTrainingTerms: 0 };
  const final = await predictForRun(pool, args);
  assert.equal(final.cutoffMoved, false);
  assert.equal(final.gradesThrough, 20261);
  // Blank the grades of the cutoff term itself (Fall 2026 on the real data when the coordinator picks it). Rolled back.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE enrollment SET attempt_state = 'active', letter = NULL
        WHERE academic_term_id = (SELECT id FROM academic_term WHERE academic_year = 2026 AND term_type = 'spring')`,
    );
    const blank = await predictForRun(client, args);
    assert.equal(blank.cutoffMoved, true);
    assert.ok(blank.gradesThrough < 20261, "grades through the term before the blank one");
    assert.ok(blank.gradesTerm, "the label can name the term the grades run through");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("prediction (v5): the coordinator can leave out students missing a prerequisite", async () => {
  const { predictForRun } = await import("../src/services/forecastPredict.service.js");
  const args = { target: { academic_year: 2026, term_type: "fall" }, cutoffOrder: 20261, draws: 100, minTrainingTerms: 0 };
  const off = await predictForRun(pool, { ...args, includeOutside: false });
  for (const c of off.courses.values()) {
    assert.equal(c.bySource.outside_prerequisites, 0);
    assert.equal(c.bySource.after_wp, 0);
  }
  assert.equal(off.includeOutside, false);
  // The run route takes the switch (a strict body would refuse an unknown key).
  const res = await run({ targetTermId: target, informationCutoffTermId: cutoff, includeOutsidePrerequisites: false });
  assert.equal(res.status, 201);
  otherRunIds.push(res.json.forecast_run_id);
});

test("prediction (v5): the coordinator can leave out registrations above the credit cap, and the label names the code", async () => {
  const { predictForRun } = await import("../src/services/forecastPredict.service.js");
  const args = { target: { academic_year: 2026, term_type: "fall" }, cutoffOrder: 20261, draws: 100, minTrainingTerms: 0 };
  const off = await predictForRun(pool, { ...args, includeAboveCap: false });
  for (const c of off.courses.values()) assert.equal(c.bySource.above_cap_exceptions, 0);
  assert.equal(off.includeAboveCap, false);
  const res = await run({ targetTermId: target, informationCutoffTermId: cutoff, includeAboveCapExceptions: false });
  assert.equal(res.status, 201);
  otherRunIds.push(res.json.forecast_run_id);
  const { codeVersion } = await import("../src/services/forecastRulesEngine.service.js");
  assert.match(codeVersion(), /^[0-9a-f]{7,12}$|^unknown$/);
});

test("coordinator marks courses as offered: the season rule honours them, the route validates them", async () => {
  const { internals } = await import("../src/services/forecastPredict.service.js");
  const cache = new Map();
  cache.marked = { type: "fall", ids: new Set(["424242"]) };
  const data = { seatsByCourse: new Map() };
  assert.equal(internals.offeredIn(data, cache, "424242", "fall", 99999), true);
  assert.equal(internals.offeredIn(data, cache, "424242", "spring", 99999), false, "only the marked season");
  assert.equal(internals.offeredIn(data, cache, "515151", "fall", 99999), false, "an unmarked course with no history");
  const bad = await run({ targetTermId: target, informationCutoffTermId: cutoff, offeredCourseIds: [999999999] });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, "INVALID_OFFERED_COURSE");
  const list = await call("GET", "/api/forecast-runs/offerable-courses", { cookie });
  assert.equal(list.status, 200);
  assert.ok(list.json.items.length > 0 && list.json.items.every((c) => c.id && c.code));
  const ok = await run({ targetTermId: target, informationCutoffTermId: cutoff, offeredCourseIds: [list.json.items[0].id] });
  assert.equal(ok.status, 201);
  otherRunIds.push(ok.json.forecast_run_id);
  const first = list.json.items[0].id;
  const unmarked = await run({ targetTermId: target, informationCutoffTermId: cutoff, offeredEstimates: [{ courseId: first, headcount: 40 }] });
  assert.equal(unmarked.status, 400);
  assert.equal(unmarked.json.error.code, "INVALID_OFFERED_ESTIMATE");
  const twice = await run({ targetTermId: target, informationCutoffTermId: cutoff, offeredCourseIds: [first], offeredEstimates: [{ courseId: first, headcount: 40 }, { courseId: first, headcount: 50 }] });
  assert.equal(twice.status, 400);
  const negative = await run({ targetTermId: target, informationCutoffTermId: cutoff, offeredCourseIds: [first], offeredEstimates: [{ courseId: first, headcount: -1 }] });
  assert.equal(negative.status, 400);
  const withEstimate = await run({ targetTermId: target, informationCutoffTermId: cutoff, offeredCourseIds: [first], offeredEstimates: [{ courseId: first, headcount: 40 }] });
  assert.equal(withEstimate.status, 201);
  otherRunIds.push(withEstimate.json.forecast_run_id);
});

test("section sizing level: P70 by default, mean or P80 by choice, anything else refused", async () => {
  const bad = await run({ targetTermId: target, informationCutoffTermId: cutoff, sizingLevel: "p90" });
  assert.equal(bad.status, 400);
  const { forecastSizing } = await import("../src/services/forecastRulesEngine.utils.js");
  const sizes = { lecture_class_size: 60, tutorial_class_size: 30, lab_class_size: null };
  // A new prediction row: sized on its stored level; every level's sections are given.
  const row = { predicted_headcount: "100.00", headcount_p70: "118.00", headcount_p80: "125.00", sizing_level: "p70", ...sizes };
  const sized = forecastSizing(row);
  assert.equal(sized.sizing_level, "p70");
  assert.equal(sized.sized_on, 118);
  assert.deepEqual(sized.sections_by_level.mean, { headcount: 100, lecture: 2, tutorial: 4, lab: null });
  assert.deepEqual(sized.sections_by_level.p70, { headcount: 118, lecture: 2, tutorial: 4, lab: null });
  assert.deepEqual(sized.sections_by_level.p80, { headcount: 125, lecture: 3, tutorial: 5, lab: null });
  // A prediction row stored before 2026-12-21: sized on P80, no P70.
  const old = forecastSizing({ predicted_headcount: "100.00", headcount_p70: null, headcount_p80: "125.00", sizing_level: null, ...sizes });
  assert.equal(old.sizing_level, "p80");
  assert.equal(old.sized_on, 125);
  assert.equal(old.sections_by_level.p70, null);
  // A rules row (no prediction): sized on the headcount, no levels.
  assert.deepEqual(forecastSizing({ predicted_headcount: "100.00", headcount_p70: null, headcount_p80: null, sizing_level: null, ...sizes }),
    { sizing_level: null, sized_on: null, sections_by_level: null });
});

test("a target further ahead than the next term keeps the rules and learned mix (no prediction columns)", async () => {
  const later = await termId(2027, "fall");
  const res = await run({ targetTermId: later, informationCutoffTermId: cutoff });
  assert.equal(res.status, 201);
  otherRunIds.push(res.json.forecast_run_id);
  assert.match(res.json.method_label, /^phase1-baseline v1/);
  const rows = await pool.query("SELECT headcount_p80, demand_by_source FROM offering_forecast WHERE forecast_run_id = $1", [res.json.forecast_run_id]);
  assert.ok(rows.rows.every((row) => row.headcount_p80 == null && row.demand_by_source == null));
});

test("a second run reproduces every course row except ids and timestamps", async () => {
  const res = await run({
    targetTermId: target,
    informationCutoffTermId: cutoff,
  });
  assert.equal(res.status, 201);
  runIds.push(res.json.forecast_run_id);
  const rowsOf = (runId) =>
    pool
      .query(
        `SELECT course_id, method, predicted_headcount, implied_lecture_sections,
                implied_tutorial_sections, implied_lab_sections, unresolved_pair_count,
                null_cap_student_count, first_year_undefined_student_count,
                cap_flag_unknown_student_count
           FROM offering_forecast WHERE forecast_run_id = $1 ORDER BY course_id`,
        [runId],
      )
      .then((r) => r.rows);
  assert.deepEqual(await rowsOf(runIds[1]), await rowsOf(runIds[0]));
});

test("run list, course rows and course detail have the coordinator shapes", async () => {
  const list = await call(
    "GET",
    `/api/forecast-runs?termId=${target}&page_size=1`,
    {
      cookie,
    },
  );
  assert.equal(list.status, 200);
  assert.ok(list.json.total >= 2);
  assert.equal(list.json.items.length, 1);
  assert.equal(list.json.items[0].id, list.json.items[0].forecast_run_id);
  assert.equal(list.json.items[0].term_type, "fall");
  assert.equal(
    (await call("GET", "/api/forecast-runs", { cookie })).status,
    400,
  );

  const runId = runIds[0];
  const courses = await call(
    "GET",
    `/api/forecast-runs/${runId}/courses?sort=-predicted_headcount`,
    {
      cookie,
    },
  );
  assert.equal(courses.status, 200);
  const top = courses.json.items[0];
  assert.ok(
    Number(top.predicted_headcount) >=
      Number(courses.json.items.at(-1).predicted_headcount),
  );
  // Every course row says whether its forecast looks off against last year, and why.
  for (const item of courses.json.items) {
    assert.equal(typeof item.needs_review, "boolean");
    assert.ok(Array.isArray(item.review_reasons));
    assert.equal(item.needs_review, item.review_reasons.length > 0);
    for (const r of item.review_reasons) assert.ok(["zero_forecast", "far_from_last_year", "new_demand"].includes(r));
  }
  for (const key of [
    "course_title",
    "credits",
    "rule_numbers",
    "decision_status",
    "headcount_low",
    "headcount_high",
    "lecture_sections_low",
    "lecture_sections_high",
  ]) {
    assert.ok(key in top, key);
  }
  // The range brackets the forecast (the stored 10th and 90th percentile of the prediction's draws).
  assert.ok(Number(top.headcount_low) <= Number(top.predicted_headcount));
  assert.ok(Number(top.headcount_high) >= Number(top.predicted_headcount));
  assert.ok("headcount_p80" in top && "demand_by_source" in top);
  for (const key of ["headcount_p70", "sizing_level", "sized_on", "sections_by_level"]) assert.ok(key in top, key);
  const incomplete = await call(
    "GET",
    `/api/forecast-runs/${runId}/courses?is_incomplete=true`,
    { cookie },
  );
  assert.ok(incomplete.json.items.every((row) => row.is_incomplete));

  const detail = await call(
    "GET",
    `/api/forecast-runs/${runId}/courses/${top.course_id}`,
    {
      cookie,
    },
  );
  assert.equal(detail.status, 200);
  assert.equal(detail.json.course.code, top.course_code);
  assert.equal(detail.json.headcount_high, top.headcount_high);
  assert.ok(
    Array.isArray(detail.json.by_rule) && Array.isArray(detail.json.components),
  );
  assert.equal(
    detail.json.line_count_total,
    detail.json.by_rule.reduce((s, r) => s + r.line_count, 0) +
      detail.json.unresolved_reasons.reduce((s, r) => s + r.line_count, 0),
  );
  assert.equal(JSON.stringify(detail.json).includes("student_id"), false);

  const unknown = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
  assert.equal(
    (await call("GET", `/api/forecast-runs/${unknown}/courses`, { cookie }))
      .status,
    404,
  );
  assert.equal(
    (
      await call("GET", `/api/forecast-runs/${runId}/courses/999999999`, {
        cookie,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await call("GET", `/api/forecast-runs/${runId}/courses?userId=1`, {
        cookie,
      })
    ).status,
    400,
  );
});

test("export: one CSV row per run and course, every result column, line counts, coordinators only", async () => {
  const one = await call("GET", `/api/forecast-runs/export?termId=${target}&runId=${runIds[0]}`, { cookie });
  assert.equal(one.status, 200);
  assert.match(one.headers.get("content-type"), /text\/csv/);
  assert.match(one.headers.get("content-disposition"), /forecast-runs\.csv/);
  const rows = one.text.trim().split("\n");
  const header = rows[0].split(",");
  for (const col of ["predicted_headcount", "implied_lecture_sections", "is_incomplete", "lines_rule_1", "lines_unresolved"])
    assert.ok(header.includes(col), col);
  const { rows: db } = await pool.query(
    "SELECT count(*)::int AS n FROM offering_forecast WHERE forecast_run_id = $1",
    [runIds[0]],
  );
  assert.equal(rows.length - 1, db[0].n);
  assert.ok(!one.text.includes("student_id"));
  // The comparison with the same term one year earlier: CS registrations per course, empty when that term has none.
  for (const col of ["previous_year_term", "previous_year_registered", "change_vs_previous_year", "change_vs_previous_year_pct"])
    assert.ok(header.includes(col), col);
  const cells = (line) => {
    const out = [];
    let cell = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { out.push(cell); cell = ""; } else cell += ch;
    }
    out.push(cell);
    return out;
  };
  const at = (name) => header.indexOf(name);
  const { rows: prevTerm } = await pool.query(
    `SELECT p.id FROM academic_term t JOIN academic_term p ON p.term_type = t.term_type AND p.academic_year = t.academic_year - 1 WHERE t.id = $1`,
    [target],
  );
  for (const line of rows.slice(1)) {
    const c = cells(line);
    const code = c[at("course_code")];
    if (!prevTerm.length) { assert.equal(c[at("previous_year_registered")], ""); continue; }
    const { rows: seen } = await pool.query(
      `SELECT count(DISTINCT e.student_id)::int AS n FROM enrollment e JOIN student s ON s.id = e.student_id
         JOIN program pr ON pr.id = s.program_id AND pr.code = 'CS' JOIN course k ON k.id = e.course_id
        WHERE e.academic_term_id = $1 AND k.code = $2`,
      [prevTerm[0].id, code],
    );
    const hasData = (await pool.query("SELECT 1 FROM enrollment WHERE academic_term_id = $1 LIMIT 1", [prevTerm[0].id])).rowCount > 0;
    if (!hasData) { assert.equal(c[at("previous_year_registered")], "", code); continue; }
    assert.equal(Number(c[at("previous_year_registered")]), seen[0].n, code);
    assert.equal(Number(c[at("change_vs_previous_year")]), Number(c[at("predicted_headcount")]) - seen[0].n, code);
  }
  const all = await call("GET", `/api/forecast-runs/export?termId=${target}`, { cookie });
  assert.ok(all.text.trim().split("\n").length - 1 >= 2 * db[0].n, "every run of the term");
  assert.equal((await call("GET", "/api/forecast-runs/export", { cookie })).status, 400);
  assert.equal((await call("GET", `/api/forecast-runs/export?termId=${target}`, { cookie: studentCookie })).status, 403);
});

test("carry-over: only a failed or withdrawn course of the previous year joins the slots", async () => {
  const { slotForStudent } = await import(
    "../src/services/forecastRulesEngine.service.js"
  );
  const slot = (id, year, course) => ({
    plan_template_id: 1,
    study_year: year,
    term_type: "fall",
    course_id: course,
    position: id,
  });
  const data = {
    slots: [slot(1, 1, 10), slot(2, 2, 20), slot(3, 2, 21), slot(4, 3, 30)],
  };
  const student = { plan_template_id: 1 };
  const target = { academic_year: 2026, term_type: "fall" };
  // Four regular semesters before the target: study year 3.
  const terms = [
    [2024, "fall"],
    [2025, "spring"],
    [2025, "fall"],
    [2026, "spring"],
  ];
  const attempt = (course, state, i) => ({
    course_id: course,
    attempt_state: state,
    academic_year: terms[i][0],
    term_type: terms[i][1],
  });
  const attempts = [
    attempt(10, "failed", 0), // year 1: too old
    attempt(20, "failed", 1), // year 2: carried over
    attempt(21, "passed", 2), // year 2: passed
    attempt(0, "passed", 3),
  ];
  const ids = slotForStudent(student, data, target, attempts).map((s) => s.course_id);
  assert.deepEqual(ids, [20, 30]);
});

test("class sizes: the table holds the built-in defaults, and a course override wins", async () => {
  const { loadClassSizes } = await import("../src/services/forecastRulesEngine.service.js");
  const { FORECAST_CLASS_SIZES } = await import("../src/services/forecastRulesEngine.utils.js");
  const loaded = await loadClassSizes(pool);
  assert.deepEqual(loaded.defaults, FORECAST_CLASS_SIZES, "seed 019 and the built-in sizes agree");
  assert.equal(loaded.overrides.size, 0);

  const { rows } = await pool.query("SELECT id::int AS id FROM course ORDER BY id LIMIT 1");
  await pool.query(
    "INSERT INTO class_size (component, course_id, size) VALUES ('lecture', $1, 99)",
    [rows[0].id],
  );
  try {
    const withOverride = await loadClassSizes(pool);
    assert.deepEqual(withOverride.overrides.get(String(rows[0].id)), { lecture: 99 });
    assert.equal(withOverride.defaults.lecture, 60);
  } finally {
    await pool.query("DELETE FROM class_size WHERE course_id = $1", [rows[0].id]);
  }
});

test("expected intake: adds the stated starters to their sheet courses, is stored, and is checked", async () => {
  const start = await termId(2027, "fall");
  const body = { targetTermId: start, informationCutoffTermId: cutoff };
  const plain = await run(body);
  assert.equal(plain.status, 201);
  runIds.push(plain.json.forecast_run_id);
  const withIntake = await run({ ...body, expectedIntake: [{ termId: start, count: 100, bylaw: "old_cs" }] });
  assert.equal(withIntake.status, 201);
  runIds.push(withIntake.json.forecast_run_id);

  const total = async (id) =>
    Number((await pool.query("SELECT sum(predicted_headcount) AS s FROM offering_forecast WHERE forecast_run_id = $1", [id])).rows[0].s);
  // 100 starters on a Year 1 Fall sheet: every slot course gets up to 100 (adherence), so the total grows.
  assert.ok((await total(withIntake.json.forecast_run_id)) > (await total(plain.json.forecast_run_id)));
  const stored = await pool.query("SELECT student_count, bylaw_code FROM forecast_run_intake WHERE forecast_run_id = $1", [withIntake.json.forecast_run_id]);
  assert.deepEqual(stored.rows, [{ student_count: 100, bylaw_code: "old_cs" }]);
  // No student rows are made for starters that do not exist.
  const lines = await pool.query(
    "SELECT count(*)::int AS n FROM forecast_line l JOIN offering_forecast f ON f.id = l.offering_forecast_id WHERE f.forecast_run_id = ANY($1::uuid[])",
    [[plain.json.forecast_run_id, withIntake.json.forecast_run_id]],
  );
  const plainLines = await pool.query("SELECT count(*)::int AS n FROM forecast_line l JOIN offering_forecast f ON f.id = l.offering_forecast_id WHERE f.forecast_run_id = $1", [plain.json.forecast_run_id]);
  assert.equal(lines.rows[0].n, plainLines.rows[0].n * 2);
  const pools = await call("GET", `/api/forecast-runs/${withIntake.json.forecast_run_id}/pools`, { cookie });
  assert.equal(pools.status, 200);
  assert.ok(Array.isArray(pools.json.items));
  const accuracy = await call("GET", `/api/forecast-runs/${plain.json.forecast_run_id}/accuracy`, { cookie });
  assert.equal(accuracy.status, 200);
  assert.equal(typeof accuracy.json.available, "boolean");
  for (const item of accuracy.json.items) {
    assert.equal(item.difference, Number((item.registered - item.forecast).toFixed(2)));
    if (item.forecast < 1) assert.equal(item.within_range, null);
  }
  if (!accuracy.json.available) assert.equal(accuracy.json.weighted_error, null);
  const missing = await call("GET", "/api/forecast-runs/00000000-0000-0000-0000-000000000000/accuracy", { cookie });
  assert.equal(missing.status, 404);
  // Zero-forecast warnings: every listed course had at least the threshold of CS registrations in the previous regular
  // term and is forecast under 0.5 seats by this run.
  const warnings = await call("GET", `/api/forecast-runs/${plain.json.forecast_run_id}/zero-forecast-warnings`, { cookie });
  assert.equal(warnings.status, 200);
  assert.ok(Array.isArray(warnings.json.items));
  for (const item of warnings.json.items) {
    assert.ok(item.previous_term_registrations >= warnings.json.min_registrations);
    assert.ok(item.forecast < 0.5);
  }
  const noWarnings = await call("GET", "/api/forecast-runs/00000000-0000-0000-0000-000000000000/zero-forecast-warnings", { cookie });
  assert.equal(noWarnings.status, 404);
  const list = await call("GET", `/api/forecast-runs?termId=${start}`, { cookie });
  const row = list.json.items.find((item) => item.forecast_run_id === withIntake.json.forecast_run_id);
  assert.equal(row.expected_intake.length, 1);
  assert.ok("latest_starter_term" in row);

  const summer = await run({ ...body, expectedIntake: [{ termId: await termId(2027, "summer"), count: 5 }] });
  assert.equal(summer.status, 400);
  assert.equal(summer.json.error.code, "INVALID_EXPECTED_INTAKE");
  const old = await run({ ...body, expectedIntake: [{ termId: await termId(2024, "fall"), count: 5 }] });
  assert.equal(old.status, 400);
});
