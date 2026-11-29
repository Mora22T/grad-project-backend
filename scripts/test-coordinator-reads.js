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

test("terms: every term, newest first; planning fields stay null", async () => {
  const res = await get("/api/coordinator/terms");
  assert.equal(res.status, 200);
  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM academic_term",
  );
  assert.equal(res.json.total, rows[0].n);
  assert.equal(res.json.items.length, rows[0].n);
  assert.equal(res.json.planning_term_id, null);
  assert.equal(res.json.default_cutoff_term_id, null);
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
  assert.equal(first.latest_completed_run_id, null);
});

test("bylaw reference: both bylaws with their stored rules", async () => {
  const res = await get("/api/coordinator/bylaw-reference");
  assert.equal(res.status, 200);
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
  assert.equal(res.json.class_sizes, null);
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
