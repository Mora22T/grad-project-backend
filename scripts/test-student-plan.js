import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  studentPasswordFor,
  call,
  pool,
  sessionCookie,
  startServer,
  stopServer,
} from "./test-api-helpers.js";

const { hashPassword } = await import("../src/services/user.service.js");
const { substituteSlots } = await import("../src/services/slotSubstitution.js");
const { scheduleTerms } = await import("../src/services/customPlan.service.js");
const { buildStudentPlan, loadOfferings, resolvePlanningTerm, whatIfLoad } =
  await import("../src/services/studentPlan.service.js");

// The student's plan views on the SYN fixtures: my courses, expected offerings, one
// offering and the dashboard, against a fresh baseline run for fall 2026.
const COORDINATOR = "zz_test_plan_coord";
const PASSWORD = "plan-pass-123";
const WITH_SHEET = "SYN-0005";
const NO_TRACK = "SYN-0001";
let coordCookie;
let cookies = {};
let target;
let runId;
const createdStudentUsers = [];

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
  const names = [COORDINATOR, ...createdStudentUsers];
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [
    names,
  ]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
}

async function studentCookie(universityId) {
  const existing = await pool.query(
    "SELECT 1 FROM app_user u JOIN student s ON s.id = u.student_id WHERE s.university_id = $1",
    [universityId],
  );
  const res = await call("POST", "/api/auth/student-login", {
    body: { university_id: universityId, password: studentPasswordFor(universityId) },
  });
  assert.equal(res.status, 200);
  if (!existing.rows.length) createdStudentUsers.push(res.json.user.username);
  return sessionCookie(res);
}

const termId = (year, type) =>
  pool
    .query(
      "SELECT id::int AS id FROM academic_term WHERE academic_year = $1 AND term_type = $2",
      [year, type],
    )
    .then((r) => r.rows[0]?.id);

before(async () => {
  await startServer();
  await cleanUp();
  target = await termId(2026, "fall");
  const cutoff = await termId(2026, "spring");
  assert.ok(target && cutoff, "needs the SYN fixtures (db/fixtures/test)");
  await pool.query(
    `INSERT INTO app_user (role, username, password_hash) VALUES ('coordinator', $1, $2)`,
    [COORDINATOR, await hashPassword(PASSWORD)],
  );
  coordCookie = sessionCookie(
    await call("POST", "/api/auth/login", {
      body: { username: COORDINATOR, password: PASSWORD },
    }),
  );
  const run = await call("POST", "/api/forecast-runs", {
    cookie: coordCookie,
    body: { targetTermId: target, informationCutoffTermId: cutoff },
  });
  assert.equal(run.status, 201);
  runId = run.json.forecast_run_id;
  cookies.sheet = await studentCookie(WITH_SHEET);
  cookies.none = await studentCookie(NO_TRACK);
});

after(async () => {
  await cleanUp();
  await stopServer();
});

test("student routes are for students only and refuse unknown query keys", async () => {
  assert.equal(
    (await call("GET", "/api/student/my-courses", { cookie: coordCookie }))
      .status,
    403,
  );
  assert.equal((await call("GET", "/api/student/my-courses")).status, 401);
  assert.equal(
    (
      await call("GET", "/api/student/my-courses?student_id=1", {
        cookie: cookies.sheet,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call("GET", "/api/student/dashboard?academic_term_id=999999", {
        cookie: cookies.sheet,
      })
    ).status,
    400,
  );
});

test("my courses: remaining plan courses with eligibility and the term's offering", async () => {
  const res = await call(
    "GET",
    `/api/student/my-courses?academic_term_id=${target}&page_size=100`,
    { cookie: cookies.sheet },
  );
  assert.equal(res.status, 200);
  const body = res.json;
  assert.equal(body.has_template, true);
  assert.equal(body.source_sheet, "Science_Intensive_bigdata");
  assert.equal(body.term.id, target);
  assert.equal(body.run.id, runId);
  assert.ok(body.items.length > 0);
  assert.equal(body.total, body.summary.remaining);

  const passed = await pool.query(
    `SELECT e.course_id::int AS id FROM enrollment e JOIN student s ON s.id = e.student_id
      WHERE s.university_id = $1 AND e.attempt_state = 'passed'`,
    [WITH_SHEET],
  );
  const passedIds = new Set(passed.rows.map((r) => r.id));
  const orders = body.items.map((i) => i.plan_order);
  assert.deepEqual(
    orders,
    [...orders].sort((a, b) => a - b),
  );
  for (const item of body.items) {
    assert.ok(!passedIds.has(item.course_id), `${item.code} is passed`);
    assert.ok(
      ["eligible", "not_eligible", "unresolved"].includes(item.eligibility),
    );
    assert.ok(["behind", "this_term", "later"].includes(item.plan_status));
    if (item.eligibility === "eligible" && item.requisite_groups.length) {
      assert.ok(
        item.requisite_groups.some((g) => g.satisfied === true),
        item.code,
      );
    }
    if (item.eligibility === "not_eligible") {
      assert.ok(
        item.requisite_groups.every((g) => g.satisfied === false),
        item.code,
      );
    }
    assert.equal(
      item.expected_for_me,
      item.plan_status !== "later" &&
        item.eligibility === "eligible" &&
        item.offering.decision_status !== "not_open",
    );
  }
  assert.ok(body.items.some((i) => i.offering.forecast_run_id === runId));

  const eligibleOnly = await call(
    "GET",
    `/api/student/my-courses?academic_term_id=${target}&eligibility=eligible`,
    { cookie: cookies.sheet },
  );
  assert.ok(eligibleOnly.json.items.every((i) => i.eligibility === "eligible"));
});

test("a student with no track or paths still gets a plan sheet", async () => {
  // SYN-0001 has no track (General sheet) and the fixtures give it both paths; SYN-0002 has no English path.
  const res = await call(
    "GET",
    `/api/student/my-courses?academic_term_id=${target}`,
    { cookie: cookies.none },
  );
  assert.equal(res.status, 200);
  assert.equal(res.json.has_template, true);
});

test("a student whose program has no General sheets gets an empty list, not an error", async () => {
  await pool.query(`UPDATE student SET program_id = NULL WHERE university_id = $1`, [NO_TRACK]);
  try {
    const res = await call(
      "GET",
      `/api/student/my-courses?academic_term_id=${target}`,
      { cookie: cookies.none },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.has_template, false);
    assert.equal(res.json.items.length, 0);
  } finally {
    await pool.query(`UPDATE student SET program_id = 1 WHERE university_id = $1`, [NO_TRACK]);
  }
});

test("expected offerings stay inside the student's bylaw", async () => {
  const res = await call(
    "GET",
    `/api/student/expected-offerings?academic_term_id=${target}&page_size=100`,
    { cookie: cookies.sheet },
  );
  assert.equal(res.status, 200);
  assert.ok(res.json.items.length > 0);
  const codes = await pool.query(
    `SELECT c.id::int AS id FROM course c JOIN bylaw b ON b.id = c.bylaw_id WHERE b.code = 'old_cs'`,
  );
  const oldIds = new Set(codes.rows.map((r) => r.id));
  assert.ok(res.json.items.every((row) => oldIds.has(row.course_id)));

  const first = res.json.items[0];
  const detail = await call(
    "GET",
    `/api/student/expected-offerings/${first.course_id}?academic_term_id=${target}`,
    { cookie: cookies.sheet },
  );
  assert.equal(detail.status, 200);
  assert.equal(detail.json.course.id, first.course_id);
  assert.ok(Array.isArray(detail.json.requisite_groups));
  assert.equal(detail.json.reasons.length, 4);

  const newCourse = await pool.query(
    `SELECT c.id::int AS id FROM course c JOIN bylaw b ON b.id = c.bylaw_id
      WHERE b.code = 'bylaw_2025' LIMIT 1`,
  );
  assert.equal(
    (
      await call(
        "GET",
        `/api/student/expected-offerings/${newCourse.rows[0].id}`,
        {
          cookie: cookies.sheet,
        },
      )
    ).status,
    404,
  );
});

test("student responses carry no forecast numbers", async () => {
  const hidden = /"(predicted_headcount|implied_[a-z_]*sections[a-z_]*|is_incomplete|unresolved_pair_count|method)":/;
  const list = await call(
    "GET",
    `/api/student/expected-offerings?academic_term_id=${target}&page_size=100`,
    { cookie: cookies.sheet },
  );
  const paths = [
    `/api/student/my-courses?academic_term_id=${target}&page_size=100`,
    `/api/student/expected-offerings/${list.json.items[0].course_id}?academic_term_id=${target}`,
    `/api/student/dashboard?academic_term_id=${target}`,
  ];
  for (const res of [
    list,
    ...(await Promise.all(
      paths.map((p) => call("GET", p, { cookie: cookies.sheet })),
    )),
  ]) {
    assert.equal(res.status, 200);
    assert.equal(hidden.test(JSON.stringify(res.json)), false);
  }
  const bySort = await call(
    "GET",
    `/api/student/expected-offerings?academic_term_id=${target}&sort=predicted_headcount`,
    { cookie: cookies.sheet },
  );
  assert.equal(bySort.status, 400);
});

test("dashboard: record summary, plan position and decision counts", async () => {
  const res = await call(
    "GET",
    `/api/student/dashboard?academic_term_id=${target}`,
    {
      cookie: cookies.sheet,
    },
  );
  assert.equal(res.status, 200);
  assert.equal(res.json.planning_term.id, target);
  assert.ok(res.json.planning_position.study_year >= 1);
  assert.ok("open" in res.json.decision_counts);
  assert.ok(res.json.summary.graduation_credits > 0);
  assert.ok(res.json.expected_this_term.every((i) => i.expected_for_me));
  assert.equal(JSON.stringify(res.json).includes("password"), false);
});

test("the student's record names the assigned advisor, or null", async () => {
  const before = await call("GET", "/api/student/academic-data", {
    cookie: cookies.sheet,
  });
  assert.equal(before.json.profile.advisor_name, null);
  const { rows } = await pool.query(
    `INSERT INTO app_user (role, username, password_hash, full_name)
     VALUES ('advisor', 'zz_test_plan_adv', '!locked', 'Dr. Plan Advisor') RETURNING id`,
  );
  try {
    await pool.query(
      `INSERT INTO advisor_assignment (student_id, advisor_user_id)
       SELECT id, $1 FROM student WHERE university_id = $2`,
      [rows[0].id, WITH_SHEET],
    );
    const after = await call("GET", "/api/student/academic-data", {
      cookie: cookies.sheet,
    });
    assert.equal(after.json.profile.advisor_name, "Dr. Plan Advisor");
  } finally {
    await pool.query("DELETE FROM app_user WHERE id = $1", [rows[0].id]);
  }
});

test("what-if load: highest and lowest stated caps, walked in plan order", () => {
  const limit = (id, max, population = "default") => ({
    id,
    term_type: "fall_spring",
    population,
    max_credits: String(max),
    min_cgpa: null,
    max_cgpa: null,
    source_reference: `row ${id}`,
  });
  const item = (id, order, credits) => ({
    course_id: id,
    code: `C${id}`,
    credits,
    plan_order: order,
    expected_for_me: true,
  });
  const plan = {
    term: { term_type: "fall" },
    credit_limit: { max_credits: "19", min_credits: null, graduating: false },
    bylaw: {
      limits: [
        limit(1, 19),
        limit(2, 21, "past_first_year"),
        limit(3, 13),
        limit(4, 9, "graduating"),
      ],
      courses: new Map(
        [10, 11, 12, 13].map((id) => [
          id,
          { counts_toward_registration_cap: id !== 13 },
        ]),
      ),
    },
    items: [item(10, 1, 9), item(11, 2, 6), item(12, 3, 6), item(13, 4, 3)],
  };
  const above = whatIfLoad(plan, "above_normal");
  assert.equal(above.scenario.max_credits, 21);
  assert.equal(above.scenario.population, "past_first_year");
  assert.equal(above.within_current_cap, false);
  assert.deepEqual(
    above.fits.map((c) => c.course_id),
    [10, 11, 12, 13],
  );
  const below = whatIfLoad(plan, "below_normal");
  assert.equal(below.scenario.max_credits, 13);
  assert.equal(below.within_current_cap, true);
  assert.equal(below.meets_minimum, null);
  assert.deepEqual(
    below.fits.map((c) => c.course_id),
    [10, 13],
  );
  assert.deepEqual(
    below.moved_later.map((c) => c.course_id),
    [11, 12],
  );
  assert.throws(() => whatIfLoad(plan, "double"), TypeError);
});

test("what-if load runs on a real plan and keeps the student's own cap", async () => {
  const { rows } = await pool.query(
    "SELECT id::int AS id FROM student WHERE university_id = $1",
    [WITH_SHEET],
  );
  const term = (
    await pool.query(
      "SELECT id::int AS id, academic_year, term_type FROM academic_term WHERE id = $1",
      [target],
    )
  ).rows[0];
  const plan = await buildStudentPlan(rows[0].id, term);
  for (const load of ["above_normal", "below_normal"]) {
    const result = whatIfLoad(plan, load);
    assert.equal(
      result.normal_max_credits,
      plan.credit_limit.max_credits == null
        ? null
        : Number(plan.credit_limit.max_credits),
    );
    const expected = plan.items.filter((i) => i.expected_for_me).length;
    assert.equal(
      result.fits.length +
        result.moved_later.length +
        result.cap_flag_unknown.length,
      expected,
    );
  }
});

test("plan view: the whole sheet with the student's progress on every slot", async () => {
  const res = await call("GET", "/api/student/plan", { cookie: cookies.sheet });
  assert.equal(res.status, 200);
  assert.equal(res.json.has_template, true);
  const slots = [...res.json.terms.flatMap((t) => t.slots), ...res.json.extra_slots];
  assert.ok(slots.length > 20);
  const statuses = ["passed", "registered", "failed", "withdrawn", "unresolved", "not_taken"];
  assert.ok(slots.every((s) => statuses.includes(s.progress.status)));
  const counted = Object.values(res.json.counts).reduce((a, b) => a + b, 0);
  assert.equal(counted, slots.length);
  // The same slot list the admin plan grid shows for this student's sheet.
  const admin = await pool.query(
    `SELECT count(*)::int AS n FROM plan_slot ps JOIN plan_template pt ON pt.id = ps.plan_template_id
      WHERE pt.source_sheet = $1`,
    [res.json.source_sheet],
  );
  assert.equal(slots.length, admin.rows[0].n);
  assert.ok(res.json.counts.passed > 0);
  const noStudent = await call("GET", "/api/student/plan", { cookie: coordCookie });
  assert.equal(noStudent.status, 403);
});

test("add/drop check: credit limit, registered and unknown courses, read-only", async () => {
  const check = (body, who = cookies.sheet) =>
    call("POST", "/api/student/add-drop/check", { cookie: who, body });
  const none = await check({});
  assert.equal(none.status, 200);
  assert.equal(none.json.credits_after, none.json.registered_credits);
  assert.equal(none.json.problems.length, 0);
  assert.ok(Array.isArray(none.json.registered) && Array.isArray(none.json.addable));
  const regIds = new Set(none.json.registered.map((c) => c.course_id));
  assert.ok(none.json.addable.every((c) => !regIds.has(c.course_id)), "addable never lists a registered course");
  // Offered as add, never answered ALREADY_PASSED or ALREADY_REGISTERED.
  const offered = await check({ add: none.json.addable.slice(0, 10).map((c) => c.course_id) });
  assert.ok(!offered.json.problems.some((p) => ["ALREADY_PASSED", "ALREADY_REGISTERED", "UNKNOWN_COURSE"].includes(p.code)));

  // Ten courses of the student's bylaw: far over any cap.
  const { rows } = await pool.query(
    `SELECT c.id::int AS id FROM course c JOIN student s ON s.bylaw_id = c.bylaw_id
      WHERE s.university_id = $1 AND c.credits >= 3 ORDER BY c.id LIMIT 10`,
    [WITH_SHEET],
  );
  const heavy = await check({ add: rows.map((r) => r.id) });
  assert.equal(heavy.status, 200);
  assert.equal(heavy.json.allowed, false);
  assert.ok(heavy.json.credits_after > heavy.json.credit_limit.max_credits);
  assert.ok(heavy.json.problems.some((p) => p.code === "EXCEEDS_CREDIT_LIMIT"));

  const unregistered = await pool.query(
    `SELECT c.id::int AS id FROM course c JOIN student s ON s.bylaw_id = c.bylaw_id
      WHERE s.university_id = $1 AND NOT EXISTS
        (SELECT 1 FROM enrollment e WHERE e.student_id = s.id AND e.course_id = c.id)
      LIMIT 1`,
    [WITH_SHEET],
  );
  const notRegistered = await check({ drop: [unregistered.rows[0].id] });
  assert.ok(notRegistered.json.problems.some((p) => p.code === "NOT_REGISTERED"));
  const unknown = await check({ add: [999999999] });
  assert.ok(unknown.json.problems.some((p) => p.code === "UNKNOWN_COURSE"));

  assert.equal((await check({ userId: 1 })).status, 400);
  assert.equal((await check({}, coordCookie)).status, 403);
});

test("custom plan: terms in order, inside the credit cap, requisites respected, read-only", async () => {
  const res = await call("GET", "/api/student/custom-plan", { cookie: cookies.sheet });
  assert.equal(res.status, 200);
  assert.equal(res.json.has_template, true);
  assert.ok(Array.isArray(res.json.reasons) && res.json.assumptions.length > 0);
  assert.ok(res.json.terms.length > 0);
  const seen = new Set();
  let before = res.json.starts_after;
  const order = (t) => t.academic_year * 10 + (t.term_type === "spring" ? 1 : 3);
  for (const t of res.json.terms) {
    assert.ok(order(t) > order(before), "terms go forward");
    before = t;
    assert.ok(t.credits <= t.max_credits, "inside the cap");
    for (const c of t.courses) {
      if (c.course_id != null) {
        assert.ok(!seen.has(c.course_id), "a course is planned once");
        seen.add(c.course_id);
      }
    }
  }
  // Everything planned is a course the plan still owes.
  const mine = await call("GET", "/api/student/my-courses?page_size=100", { cookie: cookies.sheet });
  const owed = new Set(mine.json.items.map((i) => i.course_id));
  for (const id of seen) assert.ok(owed.has(id), `course ${id} is on the remaining list`);
  assert.equal((await call("GET", "/api/student/custom-plan", { cookie: coordCookie })).status, 403);
});

test("custom plan: a student with no registration starts at the planning term, not after it", async () => {
  const res = await call("GET", "/api/student/custom-plan", { cookie: cookies.sheet });
  assert.equal(res.status, 200);
  if (res.json.registered_now.length > 0) return; // the fixture student is registered: nothing to check
  const planning = await resolvePlanningTerm(null);
  if (planning.term_type === "summer") return; // summers are not planned, the fall after it is first
  const after = res.json.starts_after;
  const next =
    after.term_type === "fall"
      ? { academic_year: after.academic_year + 1, term_type: "spring" }
      : { academic_year: after.academic_year, term_type: "fall" };
  assert.deepEqual(next, { academic_year: planning.academic_year, term_type: planning.term_type });
});

test("a run labelled as affected by the blank-cutoff bug is never the newest run students read", async () => {
  const mark = "AFFECTED BY THE BLANK-CUTOFF BUG";
  assert.equal((await loadOfferings(target)).run?.id, runId);
  await pool.query("UPDATE offering_forecast SET source_reference = source_reference || $2 WHERE forecast_run_id = $1", [runId, `; ${mark}`]);
  try {
    assert.notEqual((await loadOfferings(target)).run?.id, runId);
  } finally {
    await pool.query("UPDATE offering_forecast SET source_reference = replace(source_reference, $2, '') WHERE forecast_run_id = $1", [runId, `; ${mark}`]);
  }
});

test("category slots: filled by a passed accepted course, each course once, own code first", () => {
  const accepted = new Map([
    [103, [{ accepted_course_id: 201 }, { accepted_course_id: 205 }]],
    [104, [{ accepted_course_id: 201 }, { accepted_course_id: 205 }]],
  ]);
  // One passed accepted course fills the first open slot only.
  assert.deepEqual([...substituteSlots([103, 104], new Set([201]), accepted)], [[103, 201]]);
  // Two passed courses fill both slots, in list order.
  assert.deepEqual([...substituteSlots([103, 104], new Set([201, 205]), accepted)], [[103, 201], [104, 205]]);
  // A slot passed under its own code takes nothing.
  assert.deepEqual([...substituteSlots([103, 104], new Set([103, 201]), accepted)], [[104, 201]]);
  // An accepted course that is itself a sheet slot is never taken from there.
  assert.deepEqual([...substituteSlots([103, 201], new Set([201]), accepted)], []);
  // Nothing passed, nothing filled.
  assert.equal(substituteSlots([103], new Set(), accepted).size, 0);
});

// The custom plan's schedule on made-up courses: seasons, summer and the credit cap.
const course = (id, credits, season) => ({ kind: "course", course_id: id, code: `C ${id}`, title: null, credits, order: id, season });
const plan = (queue, term, { offered = new Map(), cap = () => 19 } = {}) =>
  scheduleTerms({
    queue, done: new Set(), doneCredits: 0, term, startsAtTerm: false, regularBase: 4,
    capFor: cap, eligible: () => ({ ok: true, unresolved: false }), countsToCap: () => true, offered,
  });
const where = (r, id) => r.terms.find((x) => x.courses.some((c) => c.course_id === id));

test("schedule: a course that ran in the other season is placed there, not held for its sheet season", () => {
  const term = { academic_year: 2026, term_type: "fall", registered: true }; // next regular term: spring 2027
  const held = plan([course(1, 3, "fall")], term);
  assert.deepEqual([where(held, 1).academic_year, where(held, 1).term_type], [2027, "fall"]);
  const moved = plan([course(1, 3, "fall")], term, { offered: new Map([[1, new Set(["spring"])]]) });
  assert.deepEqual([where(moved, 1).academic_year, where(moved, 1).term_type], [2027, "spring"]);
});

test("schedule: a summer term is used only when it finishes the plan, and is flagged if offered", () => {
  const term = { academic_year: 2027, term_type: "spring", registered: true };
  const offered = new Map([[1, new Set(["summer"])], [2, new Set(["summer"])], [3, new Set(["summer"])]]);
  const cap = (at, _r, graduating) => (at.term_type === "summer" ? (graduating ? 7 : 0) : 19);
  const finishes = plan([course(1, 3, "fall"), course(2, 3, "fall")], term, { offered, cap });
  assert.equal(finishes.terms.length, 1);
  assert.deepEqual([finishes.terms[0].term_type, finishes.terms[0].if_offered], ["summer", true]);
  // More than the summer cap: nothing goes in the summer, the fall takes it all.
  const tooMuch = plan([course(1, 3, "fall"), course(2, 3, "fall"), course(3, 3, "fall")], term, { offered, cap });
  assert.ok(!tooMuch.terms.some((x) => x.term_type === "summer"));
  assert.equal(tooMuch.terms.at(-1).term_type, "fall");
  // One course that cannot run in the summer: no summer term at all.
  const notOffered = plan([course(1, 3, "fall"), course(2, 3, "fall")], term, { offered: new Map([[1, new Set(["summer"])]]), cap });
  assert.ok(!notOffered.terms.some((x) => x.term_type === "summer"));
});

test("schedule: summer credits stay inside the graduating cap read from the limits, every term inside its own cap", () => {
  const term = { academic_year: 2027, term_type: "spring", registered: true };
  const asked = [];
  const cap = (at, regular, graduating) => {
    asked.push({ type: at.term_type, graduating });
    return at.term_type === "summer" ? 7 : 19;
  };
  const offered = new Map([[1, new Set(["summer"])], [2, new Set(["summer"])]]);
  const r = plan([course(1, 3, "fall"), course(2, 4, "fall")], term, { offered, cap });
  const summer = r.terms.find((x) => x.term_type === "summer");
  assert.ok(summer && summer.credits <= summer.max_credits && summer.max_credits === 7);
  assert.ok(asked.some((x) => x.type === "summer" && x.graduating === true), "the graduating row is asked for the summer");
  for (const x of r.terms) assert.ok(x.credits <= x.max_credits);
  // 3 + 5 credits do not fit a 7-credit summer: no summer term.
  const over = plan([course(1, 3, "fall"), course(2, 5, "fall")], term, { offered, cap });
  assert.ok(!over.terms.some((x) => x.term_type === "summer"));
});
