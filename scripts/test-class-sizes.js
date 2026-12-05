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

// Admin edits of the class sizes: defaults (with the confirmed flag) and per-course overrides.
const PASSWORD = "class-sizes-123";
const ADMIN = "zz_test_sizes_admin";
const COORDINATOR = "zz_test_sizes_coord";
let admin;
let coordinator;
let courseId;

async function cleanUp() {
  await pool.query("DELETE FROM class_size WHERE course_id IS NOT NULL");
  await pool.query(
    "UPDATE class_size SET size = 60, is_provisional = true WHERE component = 'lecture' AND course_id IS NULL",
  );
  const names = [ADMIN, COORDINATOR];
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [names]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
}

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const [username, role] of [
    [ADMIN, "admin"],
    [COORDINATOR, "coordinator"],
  ]) {
    await pool.query(
      "INSERT INTO app_user (role, username, password_hash, full_name) VALUES ($1, $2, $3, $2)",
      [role, username, hash],
    );
  }
  const login = async (username) =>
    sessionCookie(await call("POST", "/api/auth/login", { body: { username, password: PASSWORD } }));
  admin = await login(ADMIN);
  coordinator = await login(COORDINATOR);
  courseId = (await pool.query("SELECT id::int AS id FROM course ORDER BY id LIMIT 1")).rows[0].id;
});

after(async () => {
  await cleanUp();
  await stopServer();
});

const put = (path, body, cookie = admin) => call("PUT", `/api/admin/class-sizes/${path}`, { body, cookie });

test("admin only; strict bodies; unknown component and course", async () => {
  assert.equal((await call("GET", "/api/admin/class-sizes", { cookie: coordinator })).status, 403);
  assert.equal((await put("defaults/lecture", { size: 70 }, coordinator)).status, 403);
  assert.equal((await put("defaults/lecture", { size: 0 })).status, 400);
  assert.equal((await put("defaults/lecture", { size: 70, userId: 1 })).status, 400);
  assert.equal((await put("defaults/seminar", { size: 70 })).status, 400);
  assert.equal((await put("courses/999999999/lecture", { size: 70 })).status, 404);
});

test("a default changes, can be confirmed, and the change is audited once", async () => {
  const before = (await call("GET", "/api/admin/class-sizes", { cookie: admin })).json;
  assert.deepEqual(
    before.defaults.map((d) => [d.component, d.size, d.is_provisional]),
    [
      ["lecture", 60, true],
      ["tutorial", 30, true],
      ["computing_lab", 30, true],
      ["physics_circuits_lab", 15, true],
    ],
  );
  const done = await put("defaults/lecture", { size: 75, is_provisional: false });
  assert.equal(done.status, 200);
  assert.deepEqual([done.json.size, done.json.is_provisional, done.json.unchanged], [75, false, false]);
  assert.equal((await put("defaults/lecture", { size: 75 })).json.unchanged, true);
  const { rows } = await pool.query(
    "SELECT details FROM audit_event WHERE action = 'class_size.updated' AND actor_username = $1",
    [ADMIN],
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].details.size, { from: 60, to: 75 });
});

test("a course override is set, listed, changed and removed", async () => {
  const set = await put(`courses/${courseId}/tutorial`, { size: 20 });
  assert.equal(set.status, 200);
  assert.equal(set.json.unchanged, false);
  assert.equal((await put(`courses/${courseId}/tutorial`, { size: 20 })).json.unchanged, true);
  const listed = (await call("GET", "/api/admin/class-sizes", { cookie: admin })).json.overrides;
  assert.equal(listed.length, 1);
  assert.deepEqual([listed[0].course_id, listed[0].component, listed[0].size], [courseId, "tutorial", 20]);
  assert.equal((await put(`courses/${courseId}/tutorial`, { size: 25 })).json.size, 25);

  const del = await call("DELETE", `/api/admin/class-sizes/courses/${courseId}/tutorial`, { cookie: admin });
  assert.equal(del.status, 200);
  assert.equal(
    (await call("DELETE", `/api/admin/class-sizes/courses/${courseId}/tutorial`, { cookie: admin })).status,
    404,
  );
  assert.equal((await call("GET", "/api/admin/class-sizes", { cookie: admin })).json.overrides.length, 0);
});
