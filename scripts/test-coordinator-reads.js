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

// The read-only coordinator routes: terms, bylaw reference, study-plan baseline and
// decision history. A coordinator and a student account; two decision saves for history.
const COORDINATOR = "zz_test_reads_coord";
const STUDENT = "zz_test_reads_student";
const PASSWORD = "reads-pass-123";
const ROUTES = [
  "/api/coordinator/terms",
  "/api/coordinator/bylaw-reference",
  "/api/coordinator/study-plan-baseline",
  "/api/coordinator/decision-history",
];
let cookie;
let studentCookie;
let course;
let term;

async function cleanUp() {
  if (course && term) {
    await pool.query(
      "DELETE FROM offering_decision WHERE course_id = $1 AND academic_term_id = $2",
      [course.id, term.id],
    );
  }
  await pool.query("UPDATE academic_term SET is_planning_term = false");
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [
    [COORDINATOR, STUDENT],
  ]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [
    [COORDINATOR, STUDENT],
  ]);
}

const get = (path, as = cookie) => call("GET", path, { cookie: as });

before(async () => {
  await startServer();
  await cleanUp();
  course = (
    await pool.query(
      `SELECT c.id::int AS id, c.code FROM course c
        WHERE EXISTS (SELECT 1 FROM course_component cc
                       WHERE cc.course_id = c.id AND cc.component_type = 'lecture')
        ORDER BY c.code DESC LIMIT 1`,
    )
  ).rows[0];
  term = (
    await pool.query(
      "SELECT id::int AS id FROM academic_term ORDER BY id DESC LIMIT 1",
    )
  ).rows[0];
  assert.ok(course && term, "needs a seeded course and term");
  // Another test may have left a decision for this pair; history starts from a clean row.
  await pool.query(
    "DELETE FROM offering_decision WHERE course_id = $1 AND academic_term_id = $2",
    [course.id, term.id],
  );

  const hash = await hashPassword(PASSWORD);
  await pool.query(
    `INSERT INTO app_user (role, username, password_hash, full_name)
     VALUES ('coordinator', $1, $2, 'Dr. Reads Coordinator')`,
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

test("coordinator reads: student 403, signed out 401", async () => {
  for (const path of ROUTES) {
    assert.equal((await get(path, studentCookie)).status, 403, path);
    assert.equal((await call("GET", path)).status, 401, path);
  }
});

test("terms: every term, newest first, with planning term and finalised flags", async () => {
  const res = await get("/api/coordinator/terms");
  assert.equal(res.status, 200);
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM academic_term",
  );
  assert.equal(res.json.total, rows[0].n);
  assert.equal(res.json.items.length, rows[0].n);
  assert.equal(typeof res.json.planning_term_is_set, "boolean");
  const order = { spring: 1, summer: 2, fall: 3 };
  const keys = res.json.items.map(
    (t) => t.academic_year * 10 + order[t.term_type],
  );
  assert.deepEqual(
    keys,
    [...keys].sort((a, b) => b - a),
  );
  const first = res.json.items[0];
  for (const key of ["run_count", "decision_count", "registration_locked"]) {
    assert.ok(key in first, key);
  }
  assert.equal(typeof first.is_finalised, "boolean");
  assert.equal(
    res.json.items.filter((t) => t.is_planning_term).length,
    res.json.planning_term_id == null ? 0 : 1,
  );
});

test("planning term: coordinator sets one term, audited; the cutoff default is a finalised earlier term", async () => {
  const put = (body, as = cookie) =>
    call("PUT", "/api/coordinator/planning-term", { body, cookie: as });
  assert.equal((await put({ term_id: term.id }, studentCookie)).status, 403);
  assert.equal((await put({ term_id: term.id, userId: 1 })).status, 400);
  assert.equal((await put({})).status, 400);
  assert.equal((await put({ term_id: 999999999 })).status, 404);

  const done = await put({ term_id: term.id });
  assert.equal(done.status, 200);
  assert.equal(done.json.planning_term_id, term.id);
  assert.equal((await put({ term_id: term.id })).json.unchanged, true);

  const res = await get("/api/coordinator/terms");
  assert.equal(res.json.planning_term_id, term.id);
  assert.equal(res.json.planning_term_is_set, true);
  const flagged = res.json.items.filter((t) => t.is_planning_term);
  assert.deepEqual(
    flagged.map((t) => t.id),
    [term.id],
  );
  const cutoffId = res.json.default_cutoff_term_id;
  if (cutoffId != null) {
    const order = { spring: 1, summer: 2, fall: 3 };
    const key = (t) => t.academic_year * 10 + order[t.term_type];
    const cutoff = res.json.items.find((t) => t.id === cutoffId);
    assert.equal(cutoff.is_finalised, true);
    assert.ok(key(cutoff) < key(flagged[0]));
    const later = res.json.items.filter(
      (t) => t.is_finalised && key(t) < key(flagged[0]) && key(t) > key(cutoff),
    );
    assert.equal(later.length, 0, "the newest finalised earlier term");
  }

  const { rows } = await pool.query(
    "SELECT details FROM audit_event WHERE action = 'planning_term.set' AND actor_username = $1",
    [COORDINATOR],
  );
  assert.equal(rows.length, 1, "the unchanged call writes no event");
});

test("course rules: stored requisite groups of one course", async () => {
  const withRule = (
    await pool.query(
      "SELECT course_id::int AS id FROM requisite ORDER BY id LIMIT 1",
    )
  ).rows[0];
  const res = await get(`/api/courses/${withRule.id}/rules`);
  assert.equal(res.status, 200);
  assert.equal(res.json.course_id, withRule.id);
  assert.ok(res.json.course.code);
  assert.ok(res.json.groups.length > 0);
  assert.ok(res.json.groups[0].requisites[0].requisite_type);
  assert.equal((await get("/api/courses/999999999/rules")).status, 404);
  assert.equal((await get(`/api/courses/${withRule.id}/rules`, studentCookie)).status, 403);
});

test("bylaw reference: both bylaws with their stored rules", async () => {
  const res = await get("/api/coordinator/bylaw-reference");
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.json.class_sizes.defaults.map((d) => [d.component, d.size, d.is_provisional]),
    [
      ["lecture", 60, true],
      ["tutorial", 30, true],
      ["computing_lab", 30, true],
      ["physics_circuits_lab", 15, true],
    ],
  );
  assert.equal(res.json.class_sizes.override_count, 0);
  const codes = res.json.bylaws.map((b) => b.code).sort();
  assert.deepEqual(codes, ["bylaw_2025", "old_cs"]);
  for (const bylaw of res.json.bylaws) {
    assert.equal(bylaw.credit_limits.length, bylaw.rule_count);
    assert.ok(bylaw.credit_limits.length > 0, bylaw.code);
    assert.ok(Array.isArray(bylaw.standing_bands));
    assert.ok(bylaw.grade_scale?.entries.length > 0, bylaw.code);
    assert.equal(typeof bylaw.course_count, "number");
    assert.equal(typeof bylaw.requisite_count, "number");
  }
  assert.deepEqual(
    res.json.comparison.map((row) => row.parameter),
    [
      "graduation_credits",
      "pass_percentage",
      "final_exam_min_percentage",
      "training_credits_excluded_from_gpa",
    ],
  );
});

test("study-plan baseline: every sheet, and one sheet with its slots", async () => {
  const list = await get("/api/coordinator/study-plan-baseline");
  assert.equal(list.status, 200);
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM plan_template",
  );
  assert.equal(list.json.total, rows[0].n);
  assert.equal(list.json.students_without_template, null);
  const sheet = list.json.items[0];
  assert.equal(sheet.matched_student_count, null);
  assert.ok(["complete", "partial"].includes(sheet.status));

  const detail = await get(`/api/coordinator/study-plan-baseline/${sheet.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.slots.length, sheet.slot_count);
  for (const slot of detail.json.slots) {
    assert.ok(slot.course || slot.elective_pool, `slot ${slot.id}`);
  }
  assert.equal(
    (await get("/api/coordinator/study-plan-baseline/999999999")).status,
    404,
  );
  assert.equal(
    (await get("/api/coordinator/study-plan-baseline/abc")).status,
    400,
  );
});

test("study plans: a coordinator reads the admin sheets but cannot edit them", async () => {
  const list = await get("/api/admin/study-plans?page_size=1");
  assert.equal(list.status, 200);
  const id = list.json.items[0].id;
  for (const path of [
    "/api/admin/study-plans/summary",
    `/api/admin/study-plans/${id}`,
    "/api/admin/elective-pools?page_size=1",
  ]) {
    assert.equal((await get(path)).status, 200, path);
  }
  const edit = await call("POST", `/api/admin/study-plans/${id}/slots`, {
    cookie,
    body: {},
  });
  assert.equal(edit.status, 403);
  assert.equal(
    (await call("GET", "/api/admin/study-plans", { cookie: studentCookie })).status,
    403,
  );
});

test("decision history: each save is a row with the values after it", async () => {
  const save = (body) =>
    call("PUT", "/api/offering-decisions", {
      cookie,
      body: {
        course_id: course.id,
        academic_term_id: term.id,
        decision_notes: "History test.",
        ...body,
      },
    });
  assert.equal((await save({ lecture_open: true })).status, 200);
  assert.equal(
    (await save({ lecture_open: false, decision_notes: "Not this term." }))
      .status,
    200,
  );

  const res = await get(
    `/api/coordinator/decision-history?termId=${term.id}&course_id=${course.id}`,
  );
  assert.equal(res.status, 200);
  assert.equal(res.json.total, 2);
  const [latest, first] = res.json.items;
  assert.equal(first.action, "created");
  assert.equal(first.lecture_open, true);
  assert.equal(first.decision_notes, "History test.");
  assert.equal(latest.action, "updated");
  assert.equal(latest.lecture_open, false);
  assert.equal(latest.decision_notes, "Not this term.");
  assert.equal(latest.course_code, course.code);
  assert.equal(latest.actor_name, "Dr. Reads Coordinator");
  assert.ok(res.json.approvers.includes("Dr. Reads Coordinator"));

  const created = await get(
    `/api/coordinator/decision-history?course_id=${course.id}&termId=${term.id}&action=created&q=history`,
  );
  assert.deepEqual(
    created.json.items.map((row) => row.action),
    ["created"],
  );
  assert.equal(
    (await get("/api/coordinator/decision-history?userId=1")).status,
    400,
  );
  assert.equal(
    (await get("/api/coordinator/decision-history?sort=summary")).status,
    400,
  );
});
