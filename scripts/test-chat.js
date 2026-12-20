import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as helpers from "./test-api-helpers.js";

const { baseUrl, call, pool, sessionCookie, startServer, stopServer } = helpers;

const { hashPassword } = await import("../src/services/user.service.js");

// Chat: the four allowed role pairs, assigned advisor only for students, own messages only.
const PASSWORD = "chat-test-123";
const NAMES = { coord: "zz_test_chat_coord", admin: "zz_test_chat_admin", advA: "zz_test_chat_adv_a", advB: "zz_test_chat_adv_b" };
const UNI = "SYN-0006";
const ids = {};
const cookies = {};
let studentId;

async function cleanUp() {
  const names = Object.values(NAMES);
  await pool.query("DELETE FROM advisor_assignment WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)", [UNI]);
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [names]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [names]);
  await pool.query("DELETE FROM app_user WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)", [UNI]);
}
const get = (who, path) => call("GET", path, { cookie: cookies[who] });
const post = (who, path, body) => call("POST", path, { cookie: cookies[who], body });

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const [key, role] of [["coord", "coordinator"], ["admin", "admin"], ["advA", "advisor"], ["advB", "advisor"]]) {
    const { rows } = await pool.query(
      "INSERT INTO app_user (role, username, password_hash, full_name) VALUES ($1, $2, $3, $2) RETURNING id::int AS id",
      [role, NAMES[key], hash],
    );
    ids[key] = rows[0].id;
    cookies[key] = sessionCookie(await call("POST", "/api/auth/login", { body: { username: NAMES[key], password: PASSWORD } }));
  }
  studentId = (await pool.query("SELECT id::int AS id FROM student WHERE university_id = $1", [UNI])).rows[0].id;
  cookies.student = sessionCookie(await call("POST", "/api/auth/student-login", { body: { university_id: UNI, password: helpers.studentPasswordFor(UNI) } }));
  ids.student = (await pool.query("SELECT id::int AS id FROM app_user WHERE student_id = $1", [studentId])).rows[0].id;
  await call("PUT", "/api/advisor-assignments", { cookie: cookies.coord, body: { advisor_id: ids.advA, student_ids: [studentId] } });
});
after(async () => {
  await cleanUp();
  await stopServer();
});

test("signed out is 401; bad bodies are 400", async () => {
  assert.equal((await call("GET", "/api/chat/contacts")).status, 401);
  assert.equal((await post("advA", "/api/chat/messages", { to: ids.coord, body: "" })).status, 400);
  assert.equal((await post("advA", "/api/chat/messages", { to: ids.coord, body: "hi", from: 1 })).status, 400);
});

test("contacts follow the four pairs; a student sees only their assigned advisor", async () => {
  const names = async (who) => (await get(who, "/api/chat/contacts")).json.items.map((i) => i.id);
  assert.deepEqual(await names("student"), [ids.advA]);
  const adv = await names("advA");
  assert.ok(adv.includes(ids.student) && adv.includes(ids.coord) && adv.includes(ids.admin));
  assert.ok(!(await names("advB")).includes(ids.student));
  const coord = await names("coord");
  assert.ok(coord.includes(ids.advA) && coord.includes(ids.admin) && !coord.includes(ids.student));
  const admin = await names("admin");
  assert.ok(admin.includes(ids.advA) && admin.includes(ids.coord) && !admin.includes(ids.student));
});

test("sending outside a pair is 403; inside, the recipient sees it unread, then read", async () => {
  assert.equal((await post("student", "/api/chat/messages", { to: ids.advB, body: "x" })).json.error.code, "CHAT_NOT_ALLOWED");
  assert.equal((await post("student", "/api/chat/messages", { to: ids.coord, body: "x" })).status, 403);
  assert.equal((await post("advB", "/api/chat/messages", { to: ids.student, body: "x" })).status, 403);
  assert.equal((await post("coord", "/api/chat/messages", { to: ids.student, body: "x" })).status, 403);

  const sent = await post("student", "/api/chat/messages", { to: ids.advA, body: "  Hello advisor " });
  assert.equal(sent.status, 201);
  assert.equal(sent.json.body, "Hello advisor");
  assert.equal((await post("advA", "/api/chat/messages", { to: ids.student, body: "Hello student" })).status, 201);
  assert.equal((await post("coord", "/api/chat/messages", { to: ids.admin, body: "c to a" })).status, 201);
  assert.equal((await post("advA", "/api/chat/messages", { to: ids.coord, body: "adv to c" })).status, 201);
  assert.equal((await post("admin", "/api/chat/messages", { to: ids.advA, body: "a to adv" })).status, 201);

  const convs = (await get("advA", "/api/chat/conversations")).json;
  assert.equal(convs.items.length, 3);
  assert.equal(convs.unread_total, 2); // from the student and the admin
  const fromStudent = convs.items.find((i) => i.user.id === ids.student);
  assert.equal(fromStudent.unread_count, 1);
  assert.equal(fromStudent.last_message.body, "Hello student");
  assert.equal(fromStudent.last_message.mine, true);

  const thread = (await get("advA", `/api/chat/messages?with=${ids.student}`)).json;
  assert.deepEqual(thread.items.map((m) => m.body), ["Hello advisor", "Hello student"]);
  assert.deepEqual(thread.items.map((m) => m.mine), [false, true]);
  assert.equal((await post("advA", "/api/chat/read", { with: ids.student })).json.updated, 1);
  assert.equal((await get("advA", "/api/chat/conversations")).json.unread_total, 1);
  assert.equal((await get("advA", `/api/chat/messages?with=${ids.student}&limit=1`)).json.has_more, true);
  // Another account never sees this thread.
  assert.equal((await get("advB", `/api/chat/messages?with=${ids.student}`)).json.items.length, 0);
});

test("after a reassignment the old thread stays readable but sending stops", async () => {
  await call("PUT", "/api/advisor-assignments", { cookie: cookies.coord, body: { advisor_id: ids.advB, student_ids: [studentId] } });
  assert.equal((await get("student", `/api/chat/messages?with=${ids.advA}`)).json.items.length, 2);
  assert.equal((await post("student", "/api/chat/messages", { to: ids.advA, body: "still?" })).status, 403);
  assert.equal((await post("student", "/api/chat/messages", { to: ids.advB, body: "new" })).status, 201);
  assert.equal((await get("student", "/api/chat/messages?with=999999999")).status, 404);
});

test("the stream pushes a new message to the recipient and a read to the sender", async () => {
  const open = async (who) => {
    const ctl = new AbortController();
    const res = await fetch(`${baseUrl()}/api/chat/stream`, { headers: { Cookie: cookies[who] }, signal: ctl.signal });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/event-stream/);
    const reader = res.body.getReader();
    let text = "";
    return {
      async until(re) {
        while (!re.test(text)) {
          const { value, done } = await Promise.race([
            reader.read(),
            new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout, got: ${text}`)), 3000)),
          ]);
          if (done) break;
          text += new TextDecoder().decode(value);
        }
        return text;
      },
      close: () => ctl.abort(),
    };
  };
  assert.equal((await call("GET", "/api/chat/stream")).status, 401);
  const bob = await open("advB");
  const stu = await open("student");
  await bob.until(/retry/);
  await post("student", "/api/chat/messages", { to: ids.advB, body: "live one" });
  const got = await bob.until(/event: message[\s\S]*live one/);
  assert.match(got, new RegExp(`"from":${ids.student}`));
  await post("advB", "/api/chat/read", { with: ids.student });
  assert.match(await stu.until(/event: read/), new RegExp(`"by":${ids.advB}`));
  bob.close();
  stu.close();
});
