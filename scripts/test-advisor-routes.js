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

// Advisor reads on the SYN fixtures: an advisor sees only their assigned students, and
// course-level offering data names no other student.
const PASSWORD = "advisor-routes-123";
const COORDINATOR = "zz_test_advr_coord";
const ADVISOR_A = "zz_test_advr_a";
const ADVISOR_B = "zz_test_advr_b";
const A_STUDENTS = ["SYN-0001", "SYN-0005", "SYN-0006"];
const B_STUDENTS = ["SYN-0007"];
const ids = {};
const cookies = {};
const studentId = {};
let target;
let runId;

async function cleanUp() {
  if (runId) {
    await pool.query(
      `DELETE FROM forecast_line WHERE offering_forecast_id IN
         (SELECT id FROM offering_forecast WHERE forecast_run_id = $1)`,
      [runId],
    );
    await pool.query(
      "DELETE FROM offering_forecast WHERE forecast_run_id = $1",
      [runId],
    );
  }
  await pool.query(
    "DELETE FROM advisor_assignment WHERE student_id IN (SELECT id FROM student WHERE university_id LIKE 'SYN-%')",
  );
  await pool.query(
    "DELETE FROM student_course_intent WHERE student_id IN (SELECT id FROM student WHERE university_id LIKE 'SYN-%')",
  );
  const names = [COORDINATOR, ADVISOR_A, ADVISOR_B];
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [
    names,
  ]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
}

const get = (who, path) => call("GET", path, { cookie: cookies[who] });

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const [username, role] of [
    [COORDINATOR, "coordinator"],
    [ADVISOR_A, "advisor"],
    [ADVISOR_B, "advisor"],
  ]) {
    const { rows } = await pool.query(
      `INSERT INTO app_user (role, username, password_hash, full_name)
       VALUES ($1, $2, $3, $2) RETURNING id::int AS id`,
      [role, username, hash],
    );
    ids[username] = rows[0].id;
    cookies[username] = sessionCookie(
      await call("POST", "/api/auth/login", {
        body: { username, password: PASSWORD },
      }),
    );
  }
  const { rows } = await pool.query(
    "SELECT id::int AS id, university_id FROM student WHERE university_id = ANY($1)",
    [[...A_STUDENTS, ...B_STUDENTS]],
  );
  for (const row of rows) studentId[row.university_id] = row.id;
  assert.equal(rows.length, 4, "needs the SYN fixtures (db/fixtures/test)");

  const term = (year, type) =>
    pool
      .query(
        "SELECT id::int AS id FROM academic_term WHERE academic_year = $1 AND term_type = $2",
        [year, type],
      )
      .then((r) => r.rows[0].id);
  target = await term(2026, "fall");
  const run = await call("POST", "/api/forecast-runs", {
    cookie: cookies[COORDINATOR],
    body: {
      targetTermId: target,
      informationCutoffTermId: await term(2026, "spring"),
    },
  });
  runId = run.json.forecast_run_id;

  for (const [advisor, list] of [
    [ADVISOR_A, A_STUDENTS],
    [ADVISOR_B, B_STUDENTS],
  ]) {
    const res = await call("PUT", "/api/advisor-assignments", {
      cookie: cookies[COORDINATOR],
      body: {
        advisor_id: ids[advisor],
        student_ids: list.map((u) => studentId[u]),
      },
    });
    assert.equal(res.status, 200);
  }
});

after(async () => {
  await cleanUp();
  await stopServer();
});

test("advisor routes are for advisors only", async () => {
  assert.equal((await get(COORDINATOR, "/api/advisor/dashboard")).status, 403);
  assert.equal((await call("GET", "/api/advisor/students")).status, 401);
  assert.equal(
    (await get(ADVISOR_A, "/api/advisor/students?advisor_id=1")).status,
    400,
  );
});

test("dashboard and roster cover only the advisor's own students", async () => {
  const dash = await get(ADVISOR_A, "/api/advisor/dashboard");
  assert.equal(dash.status, 200);
  assert.equal(dash.json.caseload.total, 3);
  assert.equal(dash.json.caseload.without_template_count, 0);
  assert.deepEqual(
    dash.json.caseload.by_bylaw.map((r) => [r.bylaw_code, r.count]),
    [["old_cs", 3]],
  );
  assert.equal(dash.json.forecast_run.id, runId);
  assert.deepEqual(dash.json.progress_page, {
    page: 1,
    page_size: 10,
    total: 3,
  });
  const paged = await get(
    ADVISOR_A,
    "/api/advisor/dashboard?page=2&page_size=2",
  );
  assert.equal(paged.json.progress.length, 1);
  assert.equal(paged.json.progress_page.total, 3);
  assert.equal(
    (await get(ADVISOR_A, "/api/advisor/dashboard?page=0")).status,
    400,
  );
  assert.ok(dash.json.offering_overview.advisee_relevant_course_count > 0);

  const list = await get(ADVISOR_A, "/api/advisor/students?page_size=100");
  assert.deepEqual(
    list.json.items.map((r) => r.university_id).sort(),
    A_STUDENTS,
  );
  const noSheet = await get(
    ADVISOR_A,
    "/api/advisor/students?flag=no_template",
  );
  assert.deepEqual(
    noSheet.json.items.map((r) => r.university_id),
    [], // every student has a sheet since 2026-12-07 (no track = General, no path = standard path)
  );
  const empty = await get(ADVISOR_B, "/api/advisor/students");
  assert.deepEqual(
    empty.json.items.map((r) => r.university_id),
    B_STUDENTS,
  );
});

test("another advisor's student is 403; own student has transcript and plan", async () => {
  assert.equal(
    (await get(ADVISOR_A, `/api/advisor/students/${studentId["SYN-0007"]}`))
      .status,
    403,
  );
  assert.equal(
    (
      await get(
        ADVISOR_A,
        `/api/advisor/students/${studentId["SYN-0007"]}/courses`,
      )
    ).status,
    403,
  );
  assert.equal(
    (await get(ADVISOR_A, `/api/advisor/students/${studentId["SYN-0007"]}/plan`)).status,
    403,
  );
  const sheet = await get(ADVISOR_A, `/api/advisor/students/${studentId["SYN-0005"]}/plan`);
  assert.equal(sheet.status, 200);
  assert.equal(sheet.json.has_template, true);
  assert.ok(sheet.json.terms.some((t) => t.slots.some((s) => s.progress.status === "passed")));
  const grad = (id) => get(ADVISOR_A, `/api/advisor/students/${id}/expected-graduation`);
  assert.equal((await grad(studentId["SYN-0007"])).status, 403);
  const eg = await grad(studentId["SYN-0005"]);
  assert.equal(eg.status, 200);
  assert.ok(["PROJECTED", "COURSES_UNPLACED", "CREDIT_LIMIT_UNKNOWN", "NO_PLAN"].includes(eg.json.status));
  if (eg.json.status === "PROJECTED") {
    assert.equal(eg.json.expected.graduation_year, eg.json.expected.academic_year);
    assert.ok(eg.json.terms_remaining > 0 && eg.json.credits_remaining > 0);
  }
  const check = (id) =>
    call("POST", `/api/advisor/students/${id}/add-drop/check`, {
      cookie: cookies[ADVISOR_A],
      body: {},
    });
  assert.equal((await check(studentId["SYN-0007"])).status, 403);
  const ok = await check(studentId["SYN-0005"]);
  assert.equal(ok.status, 200);
  assert.equal(typeof ok.json.credits_after, "number");
  const own = await get(
    ADVISOR_A,
    `/api/advisor/students/${studentId["SYN-0005"]}`,
  );
  assert.equal(own.status, 200);
  assert.equal(own.json.profile.university_id, "SYN-0005");
  assert.ok(own.json.transcript.length > 0);
  assert.ok(own.json.transcript[0].courses.every((c) => c.attempt_number >= 1));
  assert.equal(own.json.credit_limit.max_credits, 21);

  const courses = await get(
    ADVISOR_A,
    `/api/advisor/students/${studentId["SYN-0005"]}/courses?academic_term_id=${target}`,
  );
  assert.equal(courses.status, 200);
  assert.equal(courses.json.items.length, courses.json.counts.remaining);
  assert.ok(courses.json.items.every((i) => i.plan_year && i.plan_term));
  const expected = await get(
    ADVISOR_A,
    `/api/advisor/students/${studentId["SYN-0005"]}/courses?projection=expected`,
  );
  assert.ok(expected.json.items.every((i) => i.projection === "expected"));
});

test("offerings: per-bylaw totals, advisee counts, and only own advisees named", async () => {
  const list = await get(
    ADVISOR_A,
    `/api/advisor/offerings?academic_term_id=${target}&relevant=true&page_size=100`,
  );
  assert.equal(list.status, 200);
  assert.ok(list.json.items.length > 0);
  assert.ok(
    list.json.items.every((r) => r.advisee_count > 0 && r.advisee_count <= 3),
  );
  assert.ok(list.json.totals.headcount_by_bylaw.every((r) => r.bylaw_code));
  assert.equal("predicted_headcount" in list.json.totals, false);

  const course = list.json.items.find((r) => r.offering_forecast_id != null);
  const detail = await get(
    ADVISOR_A,
    `/api/advisor/offerings/${course.course_id}?academic_term_id=${target}`,
  );
  assert.equal(detail.status, 200);
  assert.equal(detail.json.course.id, course.course_id);
  assert.ok(detail.json.forecast.evidence.by_rule);
  const named = detail.json.advisees.map((a) => a.university_id);
  assert.ok(named.length > 0);
  assert.ok(named.every((u) => A_STUDENTS.includes(u)));
  assert.equal(JSON.stringify(detail.json).includes("SYN-0007"), false);
  assert.equal(
    (await get(ADVISOR_A, "/api/advisor/offerings/999999999")).status,
    404,
  );
});

test("moving a student to another advisor moves the access too", async () => {
  await call("PUT", "/api/advisor-assignments", {
    cookie: cookies[COORDINATOR],
    body: { advisor_id: ids[ADVISOR_B], student_ids: [studentId["SYN-0005"]] },
  });
  assert.equal(
    (await get(ADVISOR_A, `/api/advisor/students/${studentId["SYN-0005"]}`))
      .status,
    403,
  );
  assert.equal(
    (await get(ADVISOR_B, `/api/advisor/students/${studentId["SYN-0005"]}`))
      .status,
    200,
  );
});

test("rules panel: advisors read both bylaws' rules and the credit requirements", async () => {
  assert.equal((await get(COORDINATOR, "/api/advisor/rules")).status, 403);
  const res = await get(ADVISOR_A, "/api/advisor/rules");
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.bylaws.map((b) => b.code).sort(), ["bylaw_2025", "old_cs"]);
  assert.ok(res.json.bylaws.every((b) => b.credit_limits.length > 0));
  const senior = res.json.credit_requirements.find((r) => r.code === "CSCI 495");
  assert.equal(senior?.min_credits_passed, 99);
});

test("advisor saves next-term intent for an assigned student; coordinator sees the counts", async () => {
  const termId = (year, type) =>
    pool
      .query("SELECT id::int AS id FROM academic_term WHERE academic_year = $1 AND term_type = $2", [year, type])
      .then((r) => r.rows[0].id);
  const coming = await termId(2027, "spring");
  const path = `/api/advisor/students/${studentId["SYN-0001"]}/intents`;
  const read = await get(ADVISOR_A, `${path}?academic_term_id=${coming}`);
  assert.equal(read.status, 200);
  assert.equal(read.json.open, true);
  assert.ok(read.json.options.length >= 2, "SYN-0001 has remaining plan courses");
  const chosen = read.json.options.slice(0, 2).map((o) => o.course_id);

  const put = (who, body, url = path) => call("PUT", url, { cookie: cookies[who], body });
  const saved = await put(ADVISOR_A, { academic_term_id: coming, course_ids: [...chosen, chosen[0]] });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.selected.map((s) => s.course_id).sort(), [...chosen].sort());
  assert.ok(saved.json.selected.every((s) => s.source === "advisor"));

  assert.equal((await put(ADVISOR_B, { academic_term_id: coming, course_ids: chosen })).status, 403);
  assert.equal((await put(ADVISOR_A, { academic_term_id: coming, course_ids: [999999] })).status, 400);
  assert.equal((await put(ADVISOR_A, { academic_term_id: coming, course_ids: chosen, student_id: 1 })).status, 400);
  const past = await termId(2025, "fall");
  assert.equal((await put(ADVISOR_A, { academic_term_id: past, course_ids: chosen })).status, 400);

  const counts = await get(COORDINATOR, `/api/coordinator/intents?academic_term_id=${coming}`);
  assert.equal(counts.status, 200);
  assert.equal(counts.json.students_with_intent, 1);
  assert.deepEqual(counts.json.items.map((i) => [i.course_id, i.intent_count]).sort(), chosen.map((c) => [c, 1]).sort());
  assert.equal((await get(ADVISOR_A, `/api/coordinator/intents?academic_term_id=${coming}`)).status, 403);

  const cleared = await put(ADVISOR_A, { academic_term_id: coming, course_ids: [] });
  assert.equal(cleared.json.selected.length, 0);
});
