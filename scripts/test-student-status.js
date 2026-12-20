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

// Student status (graduated / transferred): admin-only change with evidence, audited,
// ends sessions, blocks sign-in, leaves the forecast, and limits advisor views to history.
const PASSWORD = "student-status-123";
const ADMIN = "zz_test_stat_admin";
const COORDINATOR = "zz_test_stat_coord";
const ADVISOR = "zz_test_stat_adv";
const UNI = "SYN-0007";
let studentId;
let studentCookie;
const cookies = {};

async function cleanUp() {
  await pool.query(
    "DELETE FROM advisor_assignment WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)",
    [UNI],
  );
  await pool.query(
    "UPDATE student SET status = 'active', status_changed_at = NULL WHERE university_id = $1",
    [UNI],
  );
  const names = [ADMIN, COORDINATOR, ADVISOR];
  await pool.query(
    "DELETE FROM audit_event WHERE actor_username = ANY($1) OR entity_label = $2",
    [names, UNI],
  );
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
  await pool.query(
    "DELETE FROM app_user WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)",
    [UNI],
  );
}

const patch = (id, body, who = ADMIN) =>
  call("PATCH", `/api/admin/students/${id}/status`, {
    body,
    cookie: cookies[who],
  });

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const [username, role] of [
    [ADMIN, "admin"],
    [COORDINATOR, "coordinator"],
    [ADVISOR, "advisor"],
  ]) {
    const { rows } = await pool.query(
      `INSERT INTO app_user (role, username, password_hash, full_name)
       VALUES ($1, $2, $3, $2) RETURNING id::int AS id`,
      [role, username, hash],
    );
    cookies[username] = sessionCookie(
      await call("POST", "/api/auth/login", {
        body: { username, password: PASSWORD },
      }),
    );
    if (role === "advisor") cookies.advisorId = rows[0].id;
  }
  const { rows } = await pool.query(
    "SELECT id::int AS id FROM student WHERE university_id = $1",
    [UNI],
  );
  studentId = rows[0].id;
  await pool.query(
    "INSERT INTO advisor_assignment (student_id, advisor_user_id) VALUES ($1, $2)",
    [studentId, cookies.advisorId],
  );
  studentCookie = sessionCookie(
    await call("POST", "/api/auth/student-login", {
      body: { university_id: UNI, password: studentPasswordFor(UNI) },
    }),
  );
});

after(async () => {
  await cleanUp();
  await stopServer();
});

test("only an admin changes a status, with a strict body and evidence", async () => {
  const body = { status: "graduated", evidence_reference: "REG-1" };
  assert.equal((await patch(studentId, body, COORDINATOR)).status, 403);
  const noEvidence = await patch(studentId, { status: "graduated" });
  assert.equal(noEvidence.status, 400);
  assert.equal(
    (await patch(studentId, { ...body, evidence_reference: "  " })).status,
    400,
  );
  assert.equal(
    (await patch(studentId, { ...body, status: "expelled" })).status,
    400,
  );
  assert.equal((await patch(studentId, { ...body, userId: 1 })).status, 400);
  assert.equal((await patch(999999999, body)).status, 404);
});

test("a student on the Users list shows the status; a change is audited and ends the session", async () => {
  const me = await call("GET", "/api/me", { cookie: studentCookie });
  assert.equal(me.status, 200);

  const done = await patch(studentId, {
    status: "graduated",
    evidence_reference: "REG-2026-77",
  });
  assert.equal(done.status, 200);
  assert.equal(done.json.status, "graduated");
  assert.equal(done.json.unchanged, false);

  const again = await patch(studentId, {
    status: "graduated",
    evidence_reference: "REG-2026-78",
  });
  assert.equal(again.json.unchanged, true);

  assert.equal(
    (await call("GET", "/api/me", { cookie: studentCookie })).status,
    401,
  );

  const list = await call("GET", `/api/admin/users?q=${UNI}`, {
    cookie: cookies[ADMIN],
  });
  const row = list.json.items.find((u) => u.student_id === studentId);
  assert.equal(row.student_status, "graduated");
  assert.ok(row.student_status_changed_at);

  const { rows } = await pool.query(
    "SELECT details FROM audit_event WHERE action = 'student.status_changed' AND entity_label = $1",
    [UNI],
  );
  assert.equal(rows.length, 1, "the unchanged call writes no event");
  assert.equal(rows[0].details.evidence_reference, "REG-2026-77");
  assert.deepEqual(rows[0].details.status, { from: "active", to: "graduated" });
});

test("a graduated student cannot sign in; reactivation lets them back", async () => {
  const blocked = await call("POST", "/api/auth/student-login", {
    body: { university_id: UNI, password: studentPasswordFor(UNI) },
  });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.error.code, "STUDENT_STATUS_RESTRICTED");

  await patch(studentId, { status: "transferred", evidence_reference: "REG-9" });
  assert.equal(
    (
      await call("POST", "/api/auth/student-login", {
        body: { university_id: UNI, password: studentPasswordFor(UNI) },
      })
    ).json.error.code,
    "STUDENT_STATUS_RESTRICTED",
  );

  const back = await patch(studentId, {
    status: "active",
    evidence_reference: "REG-10",
  });
  assert.equal(back.json.status, "active");
  assert.equal(
    (
      await call("POST", "/api/auth/student-login", {
        body: { university_id: UNI, password: studentPasswordFor(UNI) },
      })
    ).status,
    200,
  );
});

test("a non-active student leaves the forecast query", async () => {
  const sql = (
    await import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL("../db/queries/forecast_students.sql", import.meta.url),
        "utf8",
      ),
    )
  ).trim();
  const has = async () =>
    (await pool.query(sql)).rows.some((r) => r.university_id === UNI);
  assert.equal(await has(), true);
  await patch(studentId, { status: "graduated", evidence_reference: "REG-11" });
  assert.equal(await has(), false);
});

test("an advisor sees a non-active student's history only", async () => {
  const get = (path) =>
    call("GET", path, { cookie: cookies[ADVISOR] });
  const overview = await get(`/api/advisor/students/${studentId}`);
  assert.equal(overview.status, 200);
  assert.equal(overview.json.student_status, "graduated");
  assert.ok(overview.json.transcript);
  assert.equal(overview.json.credit_limit, undefined);
  assert.equal(overview.json.flags, undefined);

  const courses = await get(`/api/advisor/students/${studentId}/courses`);
  assert.equal(courses.status, 403);
  assert.equal(courses.json.error.code, "HISTORICAL_RECORDS_ONLY");

  const list = await get("/api/advisor/students");
  assert.ok(!list.json.items.some((s) => s.id === studentId));

  await patch(studentId, { status: "active", evidence_reference: "REG-12" });
  assert.equal(
    (await get(`/api/advisor/students/${studentId}`)).json.student_status,
    "active",
  );
});
