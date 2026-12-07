import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { call, pool, sessionCookie, startServer, stopServer } from "./test-api-helpers.js";

const { hashPassword } = await import("../src/services/user.service.js");

// Credit-limit rules by CSV: template, validation, dry run, apply, audit.
const PASSWORD = "rules-import-123";
const COORDINATOR = "zz_test_rules_coord";
const ADVISOR = "zz_test_rules_advisor";
let coordinator;
let advisor;
let original;

async function cleanUp() {
  const names = [COORDINATOR, ADVISOR];
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [names]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
}
const importCsv = (csv, apply = false, cookie = coordinator) =>
  call("POST", "/api/rules/credit-limits/import", { body: { csv, apply }, cookie });

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const [username, role] of [[COORDINATOR, "coordinator"], [ADVISOR, "advisor"]]) {
    await pool.query(
      "INSERT INTO app_user (role, username, password_hash, full_name) VALUES ($1, $2, $3, $2)",
      [role, username, hash],
    );
  }
  const login = async (username) =>
    sessionCookie(await call("POST", "/api/auth/login", { body: { username, password: PASSWORD } }));
  coordinator = await login(COORDINATOR);
  advisor = await login(ADVISOR);
  original = (await call("GET", "/api/rules/credit-limits/template", { cookie: coordinator })).text;
});

after(async () => {
  // Put the rules back whatever the tests did.
  if (original) await importCsv(original, true);
  await cleanUp();
  await stopServer();
});

test("template is the current rules and needs a coordinator or admin", async () => {
  assert.equal((await call("GET", "/api/rules/credit-limits/template", { cookie: advisor })).status, 403);
  assert.ok(original.startsWith("bylaw,priority,term_type,population,"));
  const stored = await pool.query("SELECT count(*)::int AS n FROM credit_limit");
  assert.equal(original.trim().split("\n").length - 1, stored.rows[0].n);
});

test("the unedited template changes nothing", async () => {
  const res = await importCsv(original, true);
  assert.equal(res.status, 200);
  assert.deepEqual([res.json.created.length, res.json.updated.length, res.json.deleted.length], [0, 0, 0]);
  assert.equal(res.json.unchanged, res.json.rows);
});

test("dry run shows a change and saves nothing; apply saves it and audits it", async () => {
  const lines = original.trim().split("\n");
  const first = lines[1].split(",");
  assert.ok(first[8] !== "", "first rule states a maximum");
  const bumped = Number(first[8]) + 1;
  first[8] = String(bumped);
  const csv = [lines[0], first.join(","), ...lines.slice(2)].join("\n");

  const dry = await importCsv(csv);
  assert.equal(dry.status, 200);
  assert.equal(dry.json.applied, false);
  assert.deepEqual(dry.json.updated.map((u) => u.fields), [["max_credits"]]);
  const before = await pool.query("SELECT max_credits FROM credit_limit WHERE priority = $1 AND bylaw_id = (SELECT id FROM bylaw WHERE code = $2)", [Number(first[1]), first[0]]);
  assert.notEqual(before.rows[0].max_credits, bumped);

  const done = await importCsv(csv, true);
  assert.equal(done.json.applied, true);
  const after = await pool.query("SELECT max_credits FROM credit_limit WHERE priority = $1 AND bylaw_id = (SELECT id FROM bylaw WHERE code = $2)", [Number(first[1]), first[0]]);
  assert.equal(after.rows[0].max_credits, bumped);
  const audit = await pool.query("SELECT 1 FROM audit_event WHERE actor_username = $1 AND action = 'credit_limit.imported'", [COORDINATOR]);
  assert.equal(audit.rows.length, 1);
  // Put it back, and a row missing from the file is removed (a new one is added).
  assert.equal((await importCsv(original, true)).status, 200);
  const extra = `${original.trim()}\n${first[0]},990,summer,default,,,false,false,9,,Test row\n`;
  const added = await importCsv(extra, true);
  assert.equal(added.json.created.length, 1);
  const removed = await importCsv(original, true);
  assert.equal(removed.json.deleted.length, 1);
});

test("a file saved by Excel (BOM, CRLF, semicolons) is read like the template", async () => {
  const { parseCsv } = await import("../src/services/rulesImport.service.js");
  const cell = (c) => (/[";\n\r]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c);
  const records = parseCsv(original);
  const excel = `\uFEFF${records.map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
  assert.ok(records.some((r) => r.some((c) => c.includes(","))), "the template has cells with commas");
  const res = await importCsv(excel);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.unchanged, records.length - 1);
  assert.equal(res.json.created.length + res.json.updated.length + res.json.deleted.length, 0);
});

test("bad files are refused with one error per cell and nothing is saved", async () => {
  const head = original.split("\n")[0];
  const bad = [
    head,
    "nope,1,fall_spring,default,,,false,false,18,,Art. 1",
    "old_cs,0,weekly,default,,,false,false,18,,Art. 1",
    "old_cs,2,summer,default,3.5,2.0,maybe,false,x,,",
  ].join("\n");
  const res = await importCsv(bad, true);
  assert.equal(res.status, 400);
  const paths = res.json.error.details.map((d) => d.path);
  for (const p of ["row 2: bylaw", "row 3: priority", "row 3: term_type", "row 4: max_cgpa", "row 4: min_cgpa_inclusive", "row 4: max_credits", "row 4: source_reference"])
    assert.ok(paths.includes(p), p);
  assert.equal((await importCsv(`${head},extra\n`)).status, 400);
  assert.equal((await importCsv(head)).status, 400);
  assert.equal((await importCsv(original, true, advisor)).status, 403);
  assert.equal((await call("POST", "/api/rules/credit-limits/import", { body: { csv: original, userId: 1 }, cookie: coordinator })).status, 400);
  const stored = await pool.query("SELECT count(*)::int AS n FROM credit_limit");
  assert.equal(original.trim().split("\n").length - 1, stored.rows[0].n);
});

test("a coordinator can write credit limits directly, an advisor cannot", async () => {
  const bylawId = (await pool.query("SELECT id::int AS id FROM bylaw ORDER BY id LIMIT 1")).rows[0].id;
  const body = { bylaw_id: bylawId, term_type: "summer", population: "default", priority: 9990, max_credits: 7, source_reference: "Coordinator test" };
  assert.equal((await call("GET", "/api/admin/credit-limits/summary", { cookie: coordinator })).status, 200);
  assert.equal((await call("POST", "/api/admin/credit-limits", { cookie: advisor, body })).status, 403);
  const made = await call("POST", "/api/admin/credit-limits", { cookie: coordinator, body });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  try {
    const edited = await call("PATCH", `/api/admin/credit-limits/${made.json.id}`, { cookie: coordinator, body: { max_credits: 8 } });
    assert.equal(edited.json.max_credits, 8);
    const audit = await pool.query("SELECT 1 FROM audit_event WHERE actor_username = $1 AND action = 'credit_limit.updated'", [COORDINATOR]);
    assert.equal(audit.rowCount, 1);
  } finally {
    const gone = await call("DELETE", `/api/admin/credit-limits/${made.json.id}`, { cookie: coordinator });
    assert.equal(gone.status, 204);
  }
});
