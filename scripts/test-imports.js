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

// The admin Imports and University data pages read what npm run db:import recorded. The CLI is
// simulated here by inserting a batch, its issues and a snapshot.
const PASSWORD = "imports-pass-123";
const ADMIN = "zz_test_imports_admin";
const COORDINATOR = "zz_test_imports_coord";
const CODE = "ZZ-TEST-IMPORT";
const HASH = "a".repeat(64);
let cookie;
let coordinatorCookie;
let batchId;
let issueIds;

async function cleanUp() {
  await pool.query("DELETE FROM data_snapshot WHERE snapshot_hash = $1", [HASH]);
  await pool.query("DELETE FROM import_batch WHERE batch_code = $1", [CODE]);
  const names = [ADMIN, COORDINATOR];
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [names]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
}

const get = (path, as = cookie) => call("GET", path, { cookie: as });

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
    sessionCookie(
      await call("POST", "/api/auth/login", { body: { username, password: PASSWORD } }),
    );
  cookie = await login(ADMIN);
  coordinatorCookie = await login(COORDINATOR);

  const {
    rows: [batch],
  } = await pool.query(
    `INSERT INTO import_batch (batch_code, kind, file_name, file_size_bytes, sha256, status,
            rows_total, rows_accepted, rows_flagged, rows_rejected, rows_inserted, duration_ms, finished_at)
     VALUES ($1, 'registration_export', 'zz-test.csv', 1234, $2, 'completed', 10, 7, 1, 2, 7, 50, now())
     RETURNING id::int AS id`,
    [CODE, HASH],
  );
  batchId = batch.id;
  const { rows } = await pool.query(
    `INSERT INTO import_issue (import_batch_id, severity, outcome, code, check_code, entity, field, record_key, message, raw_value)
     VALUES ($1, 'warning', 'rejected', 'unknown_course', 'course_in_bylaw', 'enrollment', 'Course ID', 'S1|ZZ999|2026 fall', 'No course', 'ZZ999'),
            ($1, 'warning', 'rejected', 'unknown_course', 'course_in_bylaw', 'enrollment', 'Course ID', 'S2|ZZ998|2026 fall', 'No course', 'ZZ998'),
            ($1, 'info', 'flagged', 'several_grades', 'one_grade_per_term', 'enrollment', 'Grade', 'S3|CSCI101|2026 fall', 'Best kept', 'A')
     RETURNING id::int AS id`,
    [batchId],
  );
  issueIds = rows.map((r) => r.id);
  await pool.query("UPDATE data_snapshot SET is_current = false WHERE kind = 'registration'");
  await pool.query(
    `INSERT INTO data_snapshot (version_label, file_name, import_batch_id, accepted_count, flagged_count, snapshot_hash, is_current)
     VALUES ('zz-test-v1', 'zz-test.csv', $1, 7, 1, $2, true)`,
    [batchId, HASH],
  );
});

after(async () => {
  await cleanUp();
  await stopServer();
});

test("admin only; strict queries", async () => {
  assert.equal((await get("/api/admin/imports", coordinatorCookie)).status, 403);
  assert.equal((await call("GET", "/api/admin/imports")).status, 401);
  assert.equal((await get("/api/admin/imports?userId=1")).status, 400);
  assert.equal((await get(`/api/admin/imports/${batchId}/issues?bogus=1`)).status, 400);
});

test("import list, summary and detail show the recorded batch", async () => {
  const list = await get("/api/admin/imports?q=zz-test");
  assert.equal(list.json.total, 1);
  const row = list.json.items[0];
  assert.equal(row.batch_code, CODE);
  assert.equal(row.rows_rejected, 2);
  assert.deepEqual(row.issue_counts, { error: 0, warning: 2, info: 1 });
  assert.equal(row.open_review_count, 3);

  const summary = (await get("/api/admin/imports/summary")).json;
  assert.ok(summary.total_batches >= 1);
  assert.ok(summary.open_review_count >= 3);
  assert.ok(summary.kinds.some((k) => k.kind === "registration_export"));

  const detail = (await get(`/api/admin/imports/${batchId}`)).json;
  assert.equal(detail.pass_rate, 70);
  const byCode = Object.fromEntries(detail.checks.map((c) => [c.code, c]));
  assert.equal(byCode.course_in_bylaw.status, "flagged");
  assert.equal(byCode.course_in_bylaw.issue_count, 2);
  assert.equal(byCode.student_exists.status, "passed");
  assert.equal((await get("/api/admin/imports/999999999")).status, 404);
});

test("issues filter by severity, code and text; review is audited and idempotent", async () => {
  const all = (await get(`/api/admin/imports/${batchId}/issues`)).json;
  assert.equal(all.total, 3);
  const warnings = (await get(`/api/admin/imports/${batchId}/issues?severity=warning`)).json;
  assert.equal(warnings.total, 2);
  assert.equal((await get(`/api/admin/imports/${batchId}/issues?code=several_grades`)).json.total, 1);
  assert.equal((await get(`/api/admin/imports/${batchId}/issues?q=zz998`)).json.total, 1);
  assert.equal((await get("/api/admin/imports/999999999/issues")).status, 404);

  const patch = (body, id = issueIds[0], as = cookie) =>
    call("PATCH", `/api/admin/imports/${batchId}/issues/${id}`, { body, cookie: as });
  assert.equal((await patch({ review_status: "acknowledged" }, issueIds[0], coordinatorCookie)).status, 403);
  assert.equal((await patch({ review_status: "done" })).status, 400);
  assert.equal((await patch({ review_status: "acknowledged", userId: 1 })).status, 400);
  assert.equal((await patch({ review_status: "acknowledged" }, 999999999)).status, 404);

  const done = await patch({ review_status: "acknowledged" });
  assert.equal(done.status, 200);
  assert.equal(done.json.review_status, "acknowledged");
  await patch({ review_status: "acknowledged" });
  const open = (await get(`/api/admin/imports/${batchId}/issues?review_status=open`)).json;
  assert.equal(open.total, 2);

  const { rows } = await pool.query(
    "SELECT details FROM audit_event WHERE action = 'import_issue.reviewed' AND actor_username = $1",
    [ADMIN],
  );
  assert.equal(rows.length, 1, "the repeated call writes no event");
});

test("snapshots list and the University data summary show the current version", async () => {
  const snaps = (await get("/api/admin/university-data/snapshots?q=zz-test")).json;
  assert.equal(snaps.total, 1);
  assert.equal(snaps.items[0].is_current, true);
  assert.equal(snaps.items[0].snapshot_hash, HASH);
  const current = (await get("/api/admin/university-data/snapshots?is_current=true")).json;
  assert.equal(current.total, 1);
  const summary = (await get("/api/admin/university-data/summary")).json;
  assert.equal(summary.registration_snapshot.version_label, "zz-test-v1");
  assert.equal(summary.faculty_snapshot, null);
});

test("uploads stay unavailable (files load with npm run db:import)", async () => {
  const res = await call("POST", "/api/admin/imports", { cookie, body: {} });
  assert.equal(res.status, 501);
});
