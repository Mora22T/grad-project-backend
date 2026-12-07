import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  STUDENT_PASSWORD,
  call,
  pool,
  sessionCookie,
  startServer,
  stopServer,
} from "./test-api-helpers.js";

const { hashPassword } = await import("../src/services/user.service.js");

// Student sign-in with the university ID, advisor signup, and advisor assignment by
// coordinators and admins (Omar, 2026-11-29). Runs on the SYN fixtures.
const PASSWORD = "advisor-pass-123";
const COORDINATOR = "zz_test_assign_coord";
const ADMIN = "zz_test_assign_admin";
const ADVISOR_A = "zz_test_assign_adv_a";
const ADVISOR_B = "zz_test_assign_adv_b";
const SIGNUP = "zz_test_signup_adv";
const LOGIN_ID = "SYN-0010";
const staff = [COORDINATOR, ADMIN, ADVISOR_A, ADVISOR_B, SIGNUP];
let synIds;
let ids = {};
let cookies = {};

async function cleanUp() {
  await pool.query(
    "DELETE FROM advisor_assignment WHERE student_id IN (SELECT id FROM student WHERE university_id LIKE 'SYN-%')",
  );
  const loginUser = await pool.query(
    "SELECT u.username FROM app_user u JOIN student s ON s.id = u.student_id WHERE s.university_id = $1",
    [LOGIN_ID],
  );
  const names = [...staff, ...loginUser.rows.map((r) => r.username)];
  await pool.query(
    "DELETE FROM audit_event WHERE actor_username = ANY($1) OR username_attempted = ANY($2)",
    [names, [LOGIN_ID, "SYN-9999"]],
  );
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
}

const login = (username) =>
  call("POST", "/api/auth/login", { body: { username, password: PASSWORD } });

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const [username, role] of [
    [COORDINATOR, "coordinator"],
    [ADMIN, "admin"],
    [ADVISOR_A, "advisor"],
    [ADVISOR_B, "advisor"],
  ]) {
    const { rows } = await pool.query(
      `INSERT INTO app_user (role, username, password_hash, full_name)
       VALUES ($1, $2, $3, $2) RETURNING id::int AS id`,
      [role, username, hash],
    );
    ids[username] = rows[0].id;
    cookies[username] = sessionCookie(await login(username));
  }
  synIds = (
    await pool.query(
      `SELECT s.id::int AS id FROM student s JOIN program p ON p.id = s.program_id AND p.code = 'CS'
        WHERE s.university_id LIKE 'SYN-%' ORDER BY s.university_id`,
    )
  ).rows.map((r) => r.id);
  assert.ok(synIds.length >= 3, "needs the SYN fixtures (db/fixtures/test)");
});

after(async () => {
  await cleanUp();
  await stopServer();
});

test("a student signs in with the university ID and the shared password", async () => {
  const login = (body) => call("POST", "/api/auth/student-login", { body });
  const unknown = await login({
    university_id: "SYN-9999",
    password: STUDENT_PASSWORD,
  });
  assert.equal(unknown.status, 401);
  // A wrong or missing password gets the same answer as an unknown ID.
  const wrong = await login({ university_id: LOGIN_ID, password: "wrong-password" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.error.message, unknown.json.error.message);
  assert.equal((await login({ university_id: LOGIN_ID })).status, 400);
  assert.equal(
    (await login({ university_id: LOGIN_ID, password: STUDENT_PASSWORD, role: "admin" }))
      .status,
    400,
  );

  const first = await login({
    university_id: ` ${LOGIN_ID.toLowerCase()} `,
    password: STUDENT_PASSWORD,
  });
  assert.equal(first.status, 200);
  assert.equal(first.json.user.role, "student");
  assert.ok(first.json.user.student_id);
  const me = await call("GET", "/api/me", { cookie: sessionCookie(first) });
  assert.equal(me.json.user.id, first.json.user.id);

  // The second sign-in reuses the account; the account has no password of its own.
  const second = await login({
    university_id: LOGIN_ID,
    password: STUDENT_PASSWORD,
  });
  assert.equal(second.json.user.id, first.json.user.id);
  const byPassword = await call("POST", "/api/auth/login", {
    body: { username: first.json.user.username, password: STUDENT_PASSWORD },
  });
  assert.equal(byPassword.status, 401);

  await pool.query("UPDATE app_user SET is_active = false WHERE id = $1", [
    first.json.user.id,
  ]);
  const inactive = await login({
    university_id: LOGIN_ID,
    password: STUDENT_PASSWORD,
  });
  assert.equal(inactive.status, 403);
});

test("an advisor signs up, and the body cannot pick another role", async () => {
  const body = {
    username: SIGNUP,
    password: PASSWORD,
    full_name: "Dr. Signup",
  };
  assert.equal(
    (
      await call("POST", "/api/auth/signup/advisor", {
        body: { ...body, role: "admin" },
      })
    ).status,
    400,
  );
  const res = await call("POST", "/api/auth/signup/advisor", { body });
  assert.equal(res.status, 201);
  assert.equal(res.json.user.role, "advisor");
  assert.equal(res.json.user.full_name, "Dr. Signup");
  const again = await call("POST", "/api/auth/signup/advisor", { body });
  assert.equal(again.status, 409);
  assert.equal(again.json.error.code, "USERNAME_TAKEN");
});

test("only coordinators and admins manage assignments", async () => {
  for (const who of [ADVISOR_A]) {
    const res = await call("GET", "/api/advisor-assignments/advisors", {
      cookie: cookies[who],
    });
    assert.equal(res.status, 403);
  }
  assert.equal(
    (await call("GET", "/api/advisor-assignments/advisors")).status,
    401,
  );
  for (const who of [COORDINATOR, ADMIN]) {
    const res = await call("GET", "/api/advisor-assignments/advisors", {
      cookie: cookies[who],
    });
    assert.equal(res.status, 200);
    assert.ok(res.json.items.some((row) => row.id === ids[ADVISOR_A]));
  }
});

test("assign, move and remove students; one advisor per student", async () => {
  const put = (who, body) =>
    call("PUT", "/api/advisor-assignments", { cookie: cookies[who], body });
  const [s1, s2, s3] = synIds;

  const first = await put(COORDINATOR, {
    advisor_id: ids[ADVISOR_A],
    student_ids: [s1, s2, s2],
  });
  assert.equal(first.status, 200);
  assert.deepEqual(
    {
      added: first.json.added,
      moved: first.json.moved,
      unchanged: first.json.unchanged,
    },
    { added: 2, moved: 0, unchanged: 0 },
  );

  const move = await put(ADMIN, {
    advisor_id: ids[ADVISOR_B],
    student_ids: [s2, s3],
  });
  assert.deepEqual(
    {
      added: move.json.added,
      moved: move.json.moved,
      unchanged: move.json.unchanged,
    },
    { added: 1, moved: 1, unchanged: 0 },
  );
  const advisorOf = async (studentId) =>
    (
      await pool.query(
        "SELECT advisor_user_id::int AS id FROM advisor_assignment WHERE student_id = $1",
        [studentId],
      )
    ).rows.map((r) => r.id);
  assert.deepEqual(await advisorOf(s2), [ids[ADVISOR_B]]);

  const list = await call(
    "GET",
    `/api/advisor-assignments/students?advisor_id=${ids[ADVISOR_B]}&sort=university_id`,
    { cookie: cookies[COORDINATOR] },
  );
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.json.items.map((row) => row.student_id).sort(),
    [s2, s3].sort(),
  );
  assert.equal(list.json.items[0].advisor_username, ADVISOR_B);
  const unassigned = await call(
    "GET",
    "/api/advisor-assignments/students?unassigned=true&q=SYN&page_size=100",
    { cookie: cookies[COORDINATOR] },
  );
  assert.ok(unassigned.json.items.every((row) => row.advisor_id === null));
  assert.ok(
    !unassigned.json.items.some((row) => [s1, s2, s3].includes(row.student_id)),
  );
  const assignedOnly = await call(
    "GET",
    "/api/advisor-assignments/students?assigned=true&q=SYN&page_size=100",
    { cookie: cookies[COORDINATOR] },
  );
  assert.ok(assignedOnly.json.items.every((row) => row.advisor_id !== null));
  assert.ok(assignedOnly.json.items.some((row) => [s2, s3].includes(row.student_id)));

  assert.equal(
    (
      await put(COORDINATOR, {
        advisor_id: ids[COORDINATOR],
        student_ids: [s1],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await put(COORDINATOR, {
        advisor_id: ids[ADVISOR_A],
        student_ids: [999999999],
      })
    ).status,
    400,
  );

  const removed = await call("POST", "/api/advisor-assignments/unassign", {
    cookie: cookies[COORDINATOR],
    body: { student_ids: [s1, s2] },
  });
  assert.deepEqual(removed.json, { removed: 2, not_assigned: 0 });
  assert.deepEqual(await advisorOf(s1), []);

  const audit = await pool.query(
    "SELECT action FROM audit_event WHERE actor_username = ANY($1) AND action LIKE 'advisor.%'",
    [[COORDINATOR, ADMIN]],
  );
  assert.deepEqual(audit.rows.map((r) => r.action).sort(), [
    "advisor.assigned",
    "advisor.assigned",
    "advisor.unassigned",
  ]);
});
