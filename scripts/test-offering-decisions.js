import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  call,
  pool,
  sessionCookie,
  startServer,
  stopServer,
} from "./test-api-helpers.js";

const { hashPassword } = await import("../src/services/user.service.js");

// A coordinator, a student account, one course that has a lecture and a tutorial but no
// lab, and one stored forecast row for it: 2.05 headcount -> 1 lecture, 0 tutorials.
const COORDINATOR = "zz_test_decisions_coord";
const STUDENT = "zz_test_decisions_student";
const ADVISOR = "zz_test_decisions_advisor";
const PASSWORD = "decision-pass-123";
const RUN_ID = randomUUID();
let course;
let otherCourse;
let term;
let forecastId;
let otherForecastId;
let coordinatorCookie;

// Removes everything this test created, so it can run again on the same database.
async function cleanUp() {
  await pool.query(
    "DELETE FROM offering_decision WHERE approved_by_user_id IN (SELECT id FROM app_user WHERE username = $1) OR offering_forecast_id IN (SELECT id FROM offering_forecast WHERE forecast_run_id = $2)",
    [COORDINATOR, RUN_ID],
  );
  if (course && term) {
    await pool.query(
      "DELETE FROM offering_decision WHERE course_id = $1 AND academic_term_id = $2",
      [course.id, term.id],
    );
  }
  await pool.query(
    "DELETE FROM forecast_line WHERE offering_forecast_id IN (SELECT id FROM offering_forecast WHERE forecast_run_id = $1)",
    [RUN_ID],
  );
  await pool.query("DELETE FROM offering_forecast WHERE forecast_run_id = $1", [
    RUN_ID,
  ]);
  await pool.query(
    "DELETE FROM advisor_assignment WHERE advisor_user_id IN (SELECT id FROM app_user WHERE username = $1)",
    [ADVISOR],
  );
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [
    [COORDINATOR, STUDENT],
  ]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [
    [COORDINATOR, STUDENT, ADVISOR],
  ]);
}

// Stores one forecast row for a course in the test run and returns its id.
async function insertForecast(courseId, lecture, tutorial) {
  const { rows } = await pool.query(
    `INSERT INTO offering_forecast
       (forecast_run_id, academic_term_id, course_id, information_cutoff_term_id,
        method, predicted_headcount, lecture_class_size, tutorial_class_size,
        implied_lecture_sections, implied_tutorial_sections, source_reference)
     VALUES ($1, $2, $3, $2, 'simple_count', 2.05, 60, 30, $4, $5, 'test fixture')
     RETURNING id`,
    [RUN_ID, term.id, courseId, lecture, tutorial],
  );
  return Number(rows[0].id);
}

// Sends a decision as the coordinator.
function decide(body, cookie = coordinatorCookie) {
  return call("PUT", "/api/offering-decisions", { cookie, body });
}

// Builds the fixtures, signs the coordinator in, and starts the API.
before(async () => {
  await startServer();
  await cleanUp();

  [course, otherCourse] = (
    await pool.query(
      `SELECT c.id, c.code FROM course c
        WHERE EXISTS (SELECT 1 FROM course_component cc WHERE cc.course_id = c.id AND cc.component_type = 'lecture')
          AND EXISTS (SELECT 1 FROM course_component cc WHERE cc.course_id = c.id AND cc.component_type = 'tutorial')
          AND NOT EXISTS (SELECT 1 FROM course_component cc WHERE cc.course_id = c.id AND cc.component_type = 'lab')
        ORDER BY c.code LIMIT 2`,
    )
  ).rows.map((row) => ({ id: Number(row.id), code: row.code }));
  term = (
    await pool.query("SELECT id FROM academic_term ORDER BY id DESC LIMIT 1")
  ).rows[0];
  assert.ok(course && otherCourse && term, "needs seeded courses and a term");
  term.id = Number(term.id);

  forecastId = await insertForecast(course.id, 1, 0);
  otherForecastId = await insertForecast(otherCourse.id, 1, 1);

  const hash = await hashPassword(PASSWORD);
  await pool.query(
    `INSERT INTO app_user (role, username, password_hash, full_name)
     VALUES ('coordinator', $1, $2, 'Dr. Test Coordinator')`,
    [COORDINATOR, hash],
  );
  const studentRow = (
    await pool.query(
      "SELECT id FROM student WHERE university_id NOT LIKE 'ZZ-%' AND id NOT IN (SELECT student_id FROM app_user WHERE student_id IS NOT NULL) ORDER BY id LIMIT 1",
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO app_user (role, student_id, username, password_hash)
     VALUES ('student', $1, $2, $3)`,
    [studentRow.id, STUDENT, hash],
  );
  // The student is counted in the course's forecast row and has an advisor, so a decision
  // on that course reaches both.
  await pool.query(
    `INSERT INTO forecast_line (offering_forecast_id, student_id, rule_number, p)
     VALUES ($1, $2, 5, 1)`,
    [forecastId, studentRow.id],
  );
  const advisorRow = (
    await pool.query(
      `INSERT INTO app_user (role, username, password_hash, full_name)
       VALUES ('advisor', $1, $2, 'Dr. Test Advisor') RETURNING id`,
      [ADVISOR, hash],
    )
  ).rows[0];
  await pool.query(
    "INSERT INTO advisor_assignment (student_id, advisor_user_id) VALUES ($1, $2)",
    [studentRow.id, advisorRow.id],
  );

  const login = await call("POST", "/api/auth/login", {
    body: { username: COORDINATOR, password: PASSWORD },
  });
  coordinatorCookie = sessionCookie(login);
});

// Deletes the test data and stops the API.
after(async () => {
  await cleanUp();
  await stopServer();
});

test("only coordinators: student 403, signed out 401", async () => {
  const login = await call("POST", "/api/auth/login", {
    body: { username: STUDENT, password: PASSWORD },
  });
  const body = { course_id: course.id, academic_term_id: term.id };
  assert.equal((await decide(body, sessionCookie(login))).status, 403);
  assert.equal((await decide(body, null)).status, 401);
  assert.equal(
    (
      await call("GET", `/api/offering-decisions?termId=${term.id}`, {
        cookie: sessionCookie(login),
      })
    ).status,
    403,
  );
});

test("section counts and a client-sent approver are refused", async () => {
  const counts = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    lecture_sections: 2,
  });
  assert.equal(counts.status, 400);
  const approver = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    approvedBy: 1,
  });
  assert.equal(approver.status, 400);
});

test("a flag for a component the course does not have is refused", async () => {
  const res = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    lab_open: true,
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.error.details[0].path, "lab_open");
});

test("matching the implied sections needs no notes; approver comes from the session", async () => {
  const res = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    lecture_open: true,
    tutorial_open: false,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.lecture_open, true);
  assert.equal(res.json.tutorial_open, false);
  assert.equal(res.json.lab_open, null);
  assert.equal(res.json.approved_by_name, "Dr. Test Coordinator");
  assert.ok(res.json.approved_at);
  // No forecast id was sent, so the newest stored row for the course and term is cited.
  assert.equal(res.json.offering_forecast_id, forecastId);
  assert.equal(res.json.implied_lecture_sections, 1);
  assert.equal(res.json.predicted_headcount, "2.05");
  assert.equal(res.json.differs_from_implied, false);
  const { rows } = await pool.query(
    `SELECT n.params FROM notification n JOIN app_user u ON u.id = n.user_id
      WHERE u.username = $1 AND n.type = 'offering_decision'`,
    [COORDINATOR],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].params.audience, "coordinator");
  assert.equal(rows[0].params.course_code, course.code);

  const heard = await pool.query(
    `SELECT u.username, n.params FROM notification n JOIN app_user u ON u.id = n.user_id
      WHERE u.username = ANY($1) AND n.type = 'offering_decision'`,
    [[STUDENT, ADVISOR]],
  );
  const byUser = Object.fromEntries(heard.rows.map((r) => [r.username, r.params]));
  assert.equal(byUser[STUDENT].audience, "student");
  assert.equal(byUser[ADVISOR].audience, "advisor");
  assert.equal(byUser[ADVISOR].student_count, 1);
});

test("without a named row, a newer row from a run marked as affected by the blank-cutoff bug is skipped", async () => {
  const badRun = "00000000-0000-4000-8000-0000000000bd";
  const { rows } = await pool.query(
    `INSERT INTO offering_forecast
       (forecast_run_id, academic_term_id, course_id, information_cutoff_term_id,
        method, predicted_headcount, lecture_class_size, tutorial_class_size,
        implied_lecture_sections, implied_tutorial_sections, source_reference)
     VALUES ($1, $2, $3, $2, 'simple_count', 0.5, 60, 30, 0, 0, 'fixture AFFECTED BY THE BLANK-CUTOFF BUG, DO NOT USE')
     RETURNING id`,
    [badRun, term.id, course.id],
  );
  try {
    const res = await decide({
      course_id: course.id,
      academic_term_id: term.id,
      lecture_open: true,
      tutorial_open: false,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.offering_forecast_id, forecastId, "the bad run's row is not cited");
    assert.equal(res.json.implied_lecture_sections, 1);
  } finally {
    await pool.query("DELETE FROM offering_forecast WHERE id = $1", [rows[0].id]);
  }
});

test("a save that changes nothing notifies no one again", async () => {
  // Only the signed-in coordinator: shared dev accounts (seed 020) add other coordinators.
  const count = () =>
    pool
      .query(
        `SELECT count(*)::int AS n FROM notification n JOIN app_user u ON u.id = n.user_id
          WHERE n.type = 'offering_decision' AND u.username = $1`,
        [COORDINATOR],
      )
      .then((r) => r.rows[0].n);
  const before = await count();
  const same = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    lecture_open: true,
    tutorial_open: false,
  });
  assert.equal(same.status, 200);
  assert.equal(await count(), before + 1, "only the coordinator's own save notice");
});

test("differing from the implied sections needs notes, then updates the same row", async () => {
  const before = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    lecture_open: true,
  });
  const noNotes = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    lecture_open: false,
  });
  assert.equal(noNotes.status, 400);
  assert.equal(noNotes.json.error.details[0].path, "decision_notes");

  const withNotes = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    offering_forecast_id: forecastId,
    lecture_open: false,
    decision_notes: "Merged with the spring section by department request.",
  });
  assert.equal(withNotes.status, 200);
  assert.equal(withNotes.json.id, before.json.id);
  assert.equal(withNotes.json.differs_from_implied, true);
});

test("clearing every flag also clears the approver", async () => {
  const res = await decide({ course_id: course.id, academic_term_id: term.id });
  assert.equal(res.status, 200);
  assert.equal(res.json.approved_by_user_id, null);
  assert.equal(res.json.approved_at, null);
});

test("a forecast row for another course, or an unknown term, is refused", async () => {
  const wrongRow = await decide({
    course_id: course.id,
    academic_term_id: term.id,
    offering_forecast_id: otherForecastId,
    lecture_open: true,
  });
  assert.equal(wrongRow.status, 400);
  assert.equal(wrongRow.json.error.details[0].path, "offering_forecast_id");

  const badTerm = await decide({
    course_id: course.id,
    academic_term_id: 999999999,
    lecture_open: true,
  });
  assert.equal(badTerm.status, 400);
  assert.equal(badTerm.json.error.details[0].path, "academic_term_id");
});

test("GET lists the term's decisions and needs termId", async () => {
  await decide({
    course_id: course.id,
    academic_term_id: term.id,
    lecture_open: true,
  });
  const res = await call("GET", `/api/offering-decisions?termId=${term.id}`, {
    cookie: coordinatorCookie,
  });
  assert.equal(res.status, 200);
  const row = res.json.items.find((item) => item.course_id === course.id);
  assert.ok(row);
  assert.deepEqual(row.components, ["lecture", "tutorial"]);
  assert.equal(res.json.total, res.json.items.length);

  const missing = await call("GET", "/api/offering-decisions", {
    cookie: coordinatorCookie,
  });
  assert.equal(missing.status, 400);
});

test("a forecast row id alone supplies the course and term", async () => {
  const res = await decide({
    offering_forecast_id: forecastId,
    lecture_open: true,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.course_id, course.id);
  assert.equal(res.json.academic_term_id, term.id);
  assert.equal(res.json.offering_forecast_id, forecastId);

  const nothing = await decide({ lecture_open: true });
  assert.equal(nothing.status, 400);
  const onlyCourse = await decide({ course_id: course.id, lecture_open: true });
  assert.equal(onlyCourse.status, 400);
});

test("GET searches, filters, sorts and pages like the mock", async () => {
  await decide({ offering_forecast_id: forecastId, lecture_open: true });
  await decide({
    offering_forecast_id: otherForecastId,
    lecture_open: true,
    tutorial_open: true,
  });
  const list = (query) =>
    call("GET", `/api/offering-decisions?termId=${term.id}&${query}`, {
      cookie: coordinatorCookie,
    });
  const ours = (items) =>
    items
      .map((item) => item.course_id)
      .filter((id) => id === course.id || id === otherCourse.id);

  const search = await list(
    `q=${encodeURIComponent(course.code.toLowerCase())}`,
  );
  assert.ok(search.json.items.some((item) => item.course_id === course.id));
  assert.ok(
    search.json.items.every(
      (item) =>
        item.course_code.toLowerCase().includes(course.code.toLowerCase()) ||
        item.course_title.toLowerCase().includes(course.code.toLowerCase()),
    ),
  );

  const byCourse = await list(`course_id=${otherCourse.id}`);
  assert.deepEqual(ours(byCourse.json.items), [otherCourse.id]);
  assert.equal(byCourse.json.total, 1);

  const all = await list("bylaw_code=all&page_size=100");
  const asc = ours(all.json.items);
  const desc = ours((await list("sort=-course_code&page_size=100")).json.items);
  assert.deepEqual(desc, [...asc].reverse());

  const paged = await list("page_size=1&page=2");
  assert.equal(paged.json.page, 2);
  assert.equal(paged.json.page_size, 1);
  assert.equal(paged.json.items.length, 1);
  assert.equal(paged.json.total, all.json.total);

  assert.equal((await list("sort=password_hash")).status, 400);
  assert.equal((await list("page_size=500")).status, 400);
});

// GET /api/data-gaps: the gap register, read only, for coordinators.
function gaps(qs = "", cookie = coordinatorCookie) {
  return call("GET", `/api/data-gaps${qs ? `?${qs}` : ""}`, { cookie });
}

test("data gaps: coordinators only (student 403, signed out 401)", async () => {
  const login = await call("POST", "/api/auth/login", {
    body: { username: STUDENT, password: PASSWORD },
  });
  assert.equal((await gaps("", sessionCookie(login))).status, 403);
  assert.equal((await gaps("", null)).status, 401);
});

test("data gaps: lists the register with open and resolved totals", async () => {
  const res = await gaps("page_size=100");
  assert.equal(res.status, 200);
  const db = (
    await pool.query(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'open')::int AS open FROM data_gap",
    )
  ).rows[0];
  assert.equal(res.json.total, db.total);
  assert.equal(res.json.open_count, db.open);
  assert.equal(res.json.resolved_count, db.total - db.open);
  const first = res.json.items[0];
  for (const key of [
    "id",
    "category",
    "severity",
    "affected_entity",
    "status",
    "description",
    "source_reference",
    "notes",
    "created_at",
    "updated_at",
  ]) {
    assert.ok(key in first, `item has ${key}`);
  }
});

test("data gaps: filters by status, pages, and refuses unknown keys and sorts", async () => {
  const open = await gaps("status=open&page_size=100");
  assert.ok(open.json.items.every((gap) => gap.status === "open"));
  assert.equal(open.json.total, open.json.open_count);

  const paged = await gaps("page_size=1&page=2");
  assert.equal(paged.json.page, 2);
  assert.equal(
    paged.json.items.length,
    Math.min(1, Math.max(0, paged.json.total - 1)),
  );

  assert.equal((await gaps("approved_by=1")).status, 400);
  assert.equal((await gaps("sort=password_hash")).status, 400);
});

test("data gaps: coordinators cannot write to the register", async () => {
  const body = { category: "x", affected_entity: "y", description: "z" };
  assert.equal(
    (await call("POST", "/api/data-gaps", { cookie: coordinatorCookie, body }))
      .status,
    404,
  );
  assert.equal(
    (
      await call("POST", "/api/admin/data-gaps", {
        cookie: coordinatorCookie,
        body,
      })
    ).status,
    403,
  );
});

// Every save of a decision is in the audit log, in the same transaction as the save.
test("each decision save is audited with who saved it and what changed", async () => {
  const events = (decisionId) =>
    pool
      .query(
        `SELECT action, category, actor_username, actor_role, entity_label, summary, details
           FROM audit_event
          WHERE entity_type = 'offering_decision' AND entity_id = $1
          ORDER BY id`,
        [String(decisionId)],
      )
      .then((r) => r.rows);

  const first = await decide({
    course_id: otherCourse.id,
    academic_term_id: term.id,
    lecture_open: true,
    tutorial_open: true,
  });
  assert.equal(first.status, 200);
  const before = await events(first.json.id);
  const saved = before.at(-1);
  assert.equal(saved.action, "offering_decision.saved");
  assert.equal(saved.category, "offering");
  assert.equal(saved.actor_username, COORDINATOR);
  assert.equal(saved.actor_role, "coordinator");
  assert.ok(saved.entity_label.startsWith(`${otherCourse.code}, `));
  assert.equal(saved.details.forecast_id, otherForecastId);

  const second = await decide({
    course_id: otherCourse.id,
    academic_term_id: term.id,
    lecture_open: true,
    tutorial_open: false,
    decision_notes: "Tutorial merged with the other section.",
  });
  assert.equal(second.status, 200);
  const after = await events(first.json.id);
  assert.equal(after.length, before.length + 1);
  assert.deepEqual(after.at(-1).details.changes, {
    tutorial_open: { from: true, to: false },
    decision_notes: {
      from: null,
      to: "Tutorial merged with the other section.",
    },
  });

  // A refused save writes nothing.
  const refused = await decide({
    course_id: otherCourse.id,
    academic_term_id: term.id,
    lecture_open: false,
  });
  assert.equal(refused.status, 400);
  assert.equal((await events(first.json.id)).length, after.length);
});
