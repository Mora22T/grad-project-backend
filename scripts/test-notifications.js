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

// Notifications: a user reads, marks and dismisses only their own; assigning students
// to an advisor tells the student, the new advisor and the previous advisor.
const PASSWORD = "notifications-123";
const COORDINATOR = "zz_test_note_coord";
const ADVISOR_A = "zz_test_note_adv_a";
const ADVISOR_B = "zz_test_note_adv_b";
const UNI = "SYN-0006";
const ids = {};
const cookies = {};
let studentId;

async function cleanUp() {
  await pool.query(
    "DELETE FROM advisor_assignment WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)",
    [UNI],
  );
  const names = [COORDINATOR, ADVISOR_A, ADVISOR_B];
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [
    names,
  ]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
  await pool.query(
    "DELETE FROM app_user WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)",
    [UNI],
  );
}

const get = (who, path) => call("GET", path, { cookie: cookies[who] });
const post = (who, path, body) =>
  call("POST", path, { cookie: cookies[who], body });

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
  studentId = (
    await pool.query("SELECT id::int AS id FROM student WHERE university_id = $1", [UNI])
  ).rows[0].id;
  cookies.student = sessionCookie(
    await call("POST", "/api/auth/student-login", {
      body: { university_id: UNI, password: studentPasswordFor(UNI) },
    }),
  );
});

after(async () => {
  await cleanUp();
  await stopServer();
});

const assign = (advisor) =>
  call("PUT", "/api/advisor-assignments", {
    cookie: cookies[COORDINATOR],
    body: { advisor_id: ids[advisor], student_ids: [studentId] },
  });

test("signed out is 401, an unknown query key is 400", async () => {
  assert.equal((await call("GET", "/api/notifications")).status, 401);
  assert.equal((await get(ADVISOR_A, "/api/notifications?userId=1")).status, 400);
});

test("assigning a student tells the student and the advisor", async () => {
  assert.equal((await assign(ADVISOR_A)).status, 200);

  const advisor = (await get(ADVISOR_A, "/api/notifications")).json;
  assert.equal(advisor.items.length, 1);
  assert.equal(advisor.unread_count, 1);
  const item = advisor.items[0];
  assert.equal(item.type, "advisor_assignment");
  assert.equal(item.params.audience, "advisor");
  assert.equal(item.params.action, "assigned");
  assert.equal(item.params.university_id, UNI);
  assert.equal(item.link, `/advisor/students/${studentId}`);
  assert.equal(item.is_read, false);
  assert.deepEqual(advisor.counts_by_type, { advisor_assignment: 1 });

  const student = (await get("student", "/api/notifications")).json;
  assert.equal(student.items.length, 1);
  assert.equal(student.items[0].params.audience, "student");
});

test("moving the student tells the previous advisor too", async () => {
  assert.equal((await assign(ADVISOR_B)).status, 200);
  const previous = (await get(ADVISOR_A, "/api/notifications")).json;
  const out = previous.items.find((n) => n.params.audience === "previous_advisor");
  assert.ok(out);
  const incoming = (await get(ADVISOR_B, "/api/notifications")).json.items[0];
  assert.equal(incoming.params.action, "transferred");
  assert.equal(
    (await get("student", "/api/notifications")).json.items[0].params.action,
    "transferred",
  );

  const unassign = await call("POST", "/api/advisor-assignments/unassign", {
    cookie: cookies[COORDINATOR],
    body: { student_ids: [studentId] },
  });
  assert.equal(unassign.status, 200);
  const last = (await get(ADVISOR_B, "/api/notifications")).json.items[0];
  assert.equal(last.params.audience, "previous_advisor");
});

test("filters, read, read-all and dismiss touch only the user's own rows", async () => {
  const list = (await get(ADVISOR_A, "/api/notifications")).json;
  assert.equal(list.total, 2);
  const [newest, oldest] = list.items;

  const unread = await get(ADVISOR_A, "/api/notifications?is_read=false");
  assert.equal(unread.json.total, 2);
  const byText = await get(ADVISOR_A, "/api/notifications?q=caseload");
  assert.equal(byText.json.total, 2);
  assert.equal((await get(ADVISOR_A, "/api/notifications?type=forecast_ready")).json.total, 0);

  // Another user's notification looks like it does not exist.
  assert.equal((await post(ADVISOR_B, `/api/notifications/${newest.id}/read`)).status, 404);
  assert.equal((await post(ADVISOR_B, `/api/notifications/${newest.id}/dismiss`)).status, 404);

  const read = await post(ADVISOR_A, `/api/notifications/${newest.id}/read`);
  assert.equal(read.json.is_read, true);
  const again = await post(ADVISOR_A, `/api/notifications/${newest.id}/read`);
  assert.equal(again.json.read_at, read.json.read_at, "idempotent");
  assert.equal((await get(ADVISOR_A, "/api/notifications")).json.unread_count, 1);
  assert.equal(
    (await get(ADVISOR_A, "/api/notifications?is_read=true")).json.total,
    1,
  );

  const all = await post(ADVISOR_A, "/api/notifications/read-all");
  assert.equal(all.json.updated, 1);
  assert.equal(all.json.unread_count, 0);

  assert.equal((await post(ADVISOR_A, `/api/notifications/${oldest.id}/dismiss`)).status, 200);
  const after = (await get(ADVISOR_A, "/api/notifications")).json;
  assert.equal(after.total, 1);
  assert.equal((await get(ADVISOR_B, "/api/notifications")).json.total, 2);
});
