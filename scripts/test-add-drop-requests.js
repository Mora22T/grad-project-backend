import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as helpers from "./test-api-helpers.js";

const { call, pool, sessionCookie, startServer, stopServer } = helpers;
const { hashPassword } = await import("../src/services/user.service.js");

// Add/drop requests: the student asks, only the assigned advisor decides.
const PASSWORD = "adr-test-123";
const NAMES = { advA: "zz_test_adr_adv_a", advB: "zz_test_adr_adv_b" };
const UNI = "SYN-0005";
const ids = {};
const cookies = {};
let studentId;

async function cleanUp() {
  await pool.query("DELETE FROM add_drop_request WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)", [UNI]);
  await pool.query("DELETE FROM notification WHERE type LIKE 'add_drop.%' OR type = 'student_plan.saved'");
  await pool.query("DELETE FROM student_plan WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)", [UNI]);
  await pool.query("DELETE FROM enrollment WHERE attempt_state = 'active' AND student_id IN (SELECT id FROM student WHERE university_id = $1)", [UNI]);
  await pool.query("DELETE FROM advisor_assignment WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)", [UNI]);
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [Object.values(NAMES)]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [Object.values(NAMES)]);
}
const student = (method, path, body) => call(method, path, { cookie: cookies.student, body });
const adv = (who, method, path, body) => call(method, path, { cookie: cookies[who], body });

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const key of ["advA", "advB"]) {
    const { rows } = await pool.query(
      "INSERT INTO app_user (role, username, password_hash, full_name) VALUES ('advisor', $1, $2, $1) RETURNING id::int AS id",
      [NAMES[key], hash],
    );
    ids[key] = rows[0].id;
    cookies[key] = sessionCookie(await call("POST", "/api/auth/login", { body: { username: NAMES[key], password: PASSWORD } }));
  }
  studentId = (await pool.query("SELECT id::int AS id FROM student WHERE university_id = $1", [UNI])).rows[0].id;
  cookies.student = sessionCookie(await call("POST", "/api/auth/student-login", { body: { university_id: UNI, password: helpers.studentPasswordFor(UNI) } }));
  // Two courses registered now (blank grade) in the student's newest term, so one can be dropped.
  await pool.query(
    `INSERT INTO enrollment (student_id, course_id, academic_term_id, status, attempt_state)
     SELECT s.id, c.id, (SELECT max(academic_term_id) FROM enrollment WHERE student_id = s.id), 'registered', 'active'
       FROM student s JOIN course c ON c.bylaw_id = s.bylaw_id AND c.credits = 3
      WHERE s.university_id = $1
        AND NOT EXISTS (SELECT 1 FROM enrollment e WHERE e.student_id = s.id AND e.course_id = c.id)
      ORDER BY c.id LIMIT 2`, [UNI]);
  await pool.query("INSERT INTO advisor_assignment (student_id, advisor_user_id) VALUES ($1, $2)", [studentId, ids.advA]);
});
after(async () => {
  await cleanUp();
  await stopServer();
});

test("a request is refused when empty, over the limit or sent with extra keys", async () => {
  assert.equal((await student("POST", "/api/student/add-drop/requests", {})).status, 400);
  assert.equal((await student("POST", "/api/student/add-drop/requests", { add: [1], status: "approved" })).status, 400);
  const { rows } = await pool.query(
    `SELECT c.id::int AS id FROM course c JOIN student s ON s.bylaw_id = c.bylaw_id
      WHERE s.university_id = $1 AND c.credits >= 3 ORDER BY c.id LIMIT 10`, [UNI]);
  const heavy = await student("POST", "/api/student/add-drop/requests", { add: rows.map((r) => r.id) });
  assert.equal(heavy.status, 409);
  assert.equal(heavy.json.error.code, "ADD_DROP_NOT_ALLOWED");
  assert.equal((await student("GET", "/api/student/add-drop/requests")).json.items.length, 0);
});

test("student asks, the assigned advisor approves; others cannot decide", async () => {
  const base = await student("POST", "/api/student/add-drop/check", {});
  const reg = base.json.registered[0];
  assert.ok(reg, "fixture student is registered in a term");
  const made = await student("POST", "/api/student/add-drop/requests", { drop: [reg.course_id], note: "please" });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(made.json.status, "pending");
  assert.equal(made.json.drop[0].course_id, reg.course_id);
  // One open request at a time.
  assert.equal((await student("POST", "/api/student/add-drop/requests", { drop: [reg.course_id] })).json.error.code, "ADD_DROP_PENDING");

  // The advisor is told; the other advisor sees nothing and cannot decide.
  const note = await pool.query("SELECT 1 FROM notification WHERE user_id = $1 AND type = 'add_drop.requested'", [ids.advA]);
  assert.equal(note.rowCount, 1);
  assert.equal((await adv("advB", "GET", "/api/advisor/add-drop/requests")).json.items.length, 0);
  assert.equal((await adv("advB", "POST", `/api/advisor/add-drop/requests/${made.json.id}/decision`, { decision: "approved" })).status, 403);
  assert.equal((await student("POST", `/api/advisor/add-drop/requests/${made.json.id}/decision`, { decision: "approved" })).status, 403);

  const list = await adv("advA", "GET", "/api/advisor/add-drop/requests?status=pending");
  assert.equal(list.json.items.length, 1);
  const done = await adv("advA", "POST", `/api/advisor/add-drop/requests/${made.json.id}/decision`, { decision: "approved", note: "ok" });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.status, "approved");
  assert.equal(done.json.decided_by, ids.advA);
  assert.equal((await adv("advA", "POST", `/api/advisor/add-drop/requests/${made.json.id}/decision`, { decision: "rejected" })).json.error.code, "ADD_DROP_DECIDED");
  const told = await pool.query(
    "SELECT 1 FROM notification n JOIN app_user u ON u.id = n.user_id WHERE u.student_id = $1 AND n.type = 'add_drop.approved'", [studentId]);
  assert.equal(told.rowCount, 1);
  const audit = await pool.query("SELECT 1 FROM audit_event WHERE action = 'add_drop.approved' AND actor_username = $1", [NAMES.advA]);
  assert.equal(audit.rowCount, 1);
});

test("reject and cancel", async () => {
  const base = await student("POST", "/api/student/add-drop/check", {});
  const reg = base.json.registered[0];
  const first = await student("POST", "/api/student/add-drop/requests", { drop: [reg.course_id] });
  assert.equal(first.status, 201);
  const rejected = await adv("advA", "POST", `/api/advisor/add-drop/requests/${first.json.id}/decision`, { decision: "rejected", note: "no" });
  assert.equal(rejected.json.status, "rejected");
  const second = await student("POST", "/api/student/add-drop/requests", { drop: [reg.course_id] });
  assert.equal(second.status, 201);
  const cancelled = await student("POST", `/api/student/add-drop/requests/${second.json.id}/cancel`);
  assert.equal(cancelled.json.status, "cancelled");
  assert.equal((await student("POST", `/api/student/add-drop/requests/${second.json.id}/cancel`)).status, 404);
  assert.equal((await student("GET", "/api/student/add-drop/requests")).json.items.length, 3);
});

test("saved custom plan: the advisor saves the engine's plan and edits it; the student reads it", async () => {
  const empty = await student("GET", "/api/student/saved-plan");
  assert.equal(empty.json.saved, false);
  assert.equal((await adv("advB", "POST", `/api/advisor/students/${studentId}/saved-plan`)).status, 403);
  assert.equal((await student("POST", `/api/advisor/students/${studentId}/saved-plan`)).status, 403);

  const saved = await adv("advA", "POST", `/api/advisor/students/${studentId}/saved-plan`);
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  assert.equal(saved.json.source, "engine");
  assert.ok(saved.json.terms.length > 0 && saved.json.projected_graduation);
  const mine = await student("GET", "/api/student/saved-plan");
  assert.deepEqual(mine.json.terms, saved.json.terms);

  // Edit: drop the last course of the last term; a repeated course is refused.
  const terms = saved.json.terms.map((t) => ({ academic_year: t.academic_year, term_type: t.term_type, courses: t.courses.map((c) => ({ course_id: c.course_id })) }));
  const firstId = terms.flatMap((t) => t.courses).find((c) => c.course_id != null).course_id;
  const dup = structuredClone(terms);
  dup[0].courses.push({ course_id: firstId });
  assert.equal((await adv("advA", "PUT", `/api/advisor/students/${studentId}/saved-plan`, { terms: dup })).status, 400);
  assert.equal((await adv("advA", "PUT", `/api/advisor/students/${studentId}/saved-plan`, { terms: [{ academic_year: 2030, term_type: "fall", courses: [{ course_id: 999999999 }] }] })).status, 400);
  terms.at(-1).courses.pop();
  const edited = await adv("advA", "PUT", `/api/advisor/students/${studentId}/saved-plan`, { terms });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.equal(edited.json.source, "advisor");
  assert.equal((await adv("advB", "GET", `/api/advisor/students/${studentId}/saved-plan`)).status, 403);

  assert.equal((await adv("advA", "DELETE", `/api/advisor/students/${studentId}/saved-plan`)).status, 200);
  assert.equal((await adv("advA", "DELETE", `/api/advisor/students/${studentId}/saved-plan`)).status, 404);
  assert.equal((await student("GET", "/api/student/saved-plan")).json.saved, false);
});
