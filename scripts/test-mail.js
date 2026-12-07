import assert from "node:assert/strict";
import net from "node:net";
import { after, before, test } from "node:test";
import {
  call,
  pool,
  sessionCookie,
  startServer,
  stopServer,
} from "./test-api-helpers.js";

const { hashPassword } = await import("../src/services/user.service.js");
const { env } = await import("../src/config/env.js");

// Email copies of notifications, caught by a minimal SMTP server on a free local port.
const PASSWORD = "mail-test-123";
const COORDINATOR = "zz_test_mail_coord";
const ADVISOR = "zz_test_mail_adv";
const UNI = "SYN-0006";
const received = [];
let smtp;
let coordCookie;
let advisorId;
let studentId;

function startSmtp() {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      let data = false;
      let buffer = "";
      let mail = { to: [] };
      socket.write("220 test\r\n");
      socket.on("data", (chunk) => {
        buffer += chunk.toString();
        if (data) {
          if (!buffer.endsWith("\r\n.\r\n")) return;
          mail.body = buffer;
          received.push(mail);
          mail = { to: [] };
          data = false;
          buffer = "";
          socket.write("250 ok\r\n");
          return;
        }
        for (const line of buffer.split("\r\n").filter(Boolean)) {
          if (/^EHLO/i.test(line)) socket.write("250 test\r\n");
          else if (/^RCPT TO/i.test(line)) {
            mail.to.push(line.match(/<(.+)>/)[1]);
            socket.write("250 ok\r\n");
          } else if (/^DATA/i.test(line)) {
            data = true;
            socket.write("354 go\r\n");
          } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
          else socket.write("250 ok\r\n");
        }
        if (!data) buffer = "";
      });
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function cleanUp() {
  await pool.query(
    "DELETE FROM advisor_assignment WHERE student_id IN (SELECT id FROM student WHERE university_id = $1)",
    [UNI],
  );
  await pool.query("DELETE FROM audit_event WHERE actor_username = ANY($1)", [
    [COORDINATOR, ADVISOR],
  ]);
  await pool.query("DELETE FROM app_user WHERE username = ANY($1)", [
    [COORDINATOR, ADVISOR],
  ]);
}

before(async () => {
  await startServer();
  await cleanUp();
  const hash = await hashPassword(PASSWORD);
  for (const [username, role] of [
    [COORDINATOR, "coordinator"],
    [ADVISOR, "advisor"],
  ]) {
    const { rows } = await pool.query(
      "INSERT INTO app_user (role, username, password_hash, full_name) VALUES ($1, $2, $3, $2) RETURNING id::int AS id",
      [role, username, hash],
    );
    if (role === "advisor") advisorId = rows[0].id;
  }
  coordCookie = sessionCookie(
    await call("POST", "/api/auth/login", {
      body: { username: COORDINATOR, password: PASSWORD },
    }),
  );
  studentId = (
    await pool.query(
      "SELECT id::int AS id FROM student WHERE university_id = $1",
      [UNI],
    )
  ).rows[0].id;
  smtp = await startSmtp();
  // The local test server takes plain mail: ignore any real login from .env.
  env.smtpUser = "";
  env.smtpPass = "";
  env.mailToOverride = "";
});

after(async () => {
  env.smtpHost = "";
  env.mailToOverride = "";
  smtp?.close();
  await cleanUp();
  await stopServer();
});

const assign = () =>
  call("PUT", "/api/advisor-assignments", {
    cookie: coordCookie,
    body: { advisor_id: advisorId, student_ids: [studentId] },
  });
const waitFor = async (n) => {
  for (let i = 0; i < 40 && received.length < n; i += 1)
    await new Promise((r) => setTimeout(r, 50));
};

test("no SMTP host: the change saves and nothing is sent", async () => {
  env.smtpHost = "";
  assert.equal((await assign()).status, 200);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(received.length, 0);
});

test("with an SMTP host: the advisor gets an email copy after the change commits", async () => {
  await pool.query("DELETE FROM advisor_assignment WHERE student_id = $1", [
    studentId,
  ]);
  env.smtpHost = "127.0.0.1";
  env.smtpPort = smtp.address().port;
  assert.equal((await assign()).status, 200);
  await waitFor(1);
  assert.ok(
    received.some((m) => m.to.includes(`${ADVISOR}@${env.mailDomain}`)),
    JSON.stringify(received.map((m) => m.to)),
  );
  assert.match(received[0].body, /Subject:/);
});

test("MAIL_TO_OVERRIDE sends it to one address and names the real recipient", async () => {
  await pool.query("DELETE FROM advisor_assignment WHERE student_id = $1", [
    studentId,
  ]);
  env.smtpHost = "127.0.0.1";
  env.smtpPort = smtp.address().port;
  env.mailToOverride = "me@example.test";
  const n = received.length;
  assert.equal((await assign()).status, 200);
  await waitFor(n + 1);
  env.mailToOverride = "";
  const mail = received[n];
  assert.deepEqual(mail.to, ["me@example.test"]);
  assert.match(mail.body, new RegExp(`Subject: \\[to: ${ADVISOR}\\]`));
});

test("a mail server that is down does not fail the change", async () => {
  env.smtpHost = "127.0.0.1";
  env.smtpPort = 1; // nothing listens here
  await pool.query("DELETE FROM advisor_assignment WHERE student_id = $1", [
    studentId,
  ]);
  assert.equal((await assign()).status, 200);
});

test("a refused change sends nothing", async () => {
  env.smtpHost = "127.0.0.1";
  env.smtpPort = smtp.address().port;
  await new Promise((r) => setTimeout(r, 300));
  const before = received.length;
  const res = await call("PUT", "/api/advisor-assignments", {
    cookie: coordCookie,
    body: { advisor_id: advisorId, student_ids: [-5] },
  });
  assert.ok(res.status >= 400);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(received.length, before);
});
