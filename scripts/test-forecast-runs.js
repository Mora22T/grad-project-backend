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
let cookie;
let studentCookie;
let target;
let cutoff;

async function cleanUp() {
  if (runIds.length) {
    await pool.query(
      `DELETE FROM forecast_line WHERE offering_forecast_id IN
         (SELECT id FROM offering_forecast WHERE forecast_run_id = ANY($1::uuid[]))`,
      [runIds],
    );
    await pool.query(
      "DELETE FROM offering_forecast WHERE forecast_run_id = ANY($1::uuid[])",
      [runIds],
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
  assert.equal(res.json.method_label, "phase1-baseline v1");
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

  // Headcount is the unrounded sum of the resolved p, and 2025 courses never use rates.
  const sums = await pool.query(
    `SELECT f.predicted_headcount, f.method, b.code AS bylaw_code,
            COALESCE(sum(l.p) FILTER (WHERE NOT l.is_unresolved AND NOT l.trimmed_by_cap), 0) AS p_sum
       FROM offering_forecast f
       JOIN course c ON c.id = f.course_id JOIN bylaw b ON b.id = c.bylaw_id
       LEFT JOIN forecast_line l ON l.offering_forecast_id = f.id
      WHERE f.forecast_run_id = $1
      GROUP BY f.id, b.code`,
    [res.json.forecast_run_id],
  );
  for (const row of sums.rows) {
    assert.equal(Number(row.predicted_headcount), Number(row.p_sum));
    if (row.bylaw_code === "bylaw_2025")
      assert.equal(row.method, "simple_count");
  }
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
  for (const key of [
    "course_title",
    "credits",
    "rule_numbers",
    "decision_status",
  ]) {
    assert.ok(key in top, key);
  }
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
