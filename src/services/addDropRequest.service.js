import { query } from "../config/db.js";
import { transaction } from "../utils/transaction.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "./audit.service.js";
import { checkAddDrop } from "./addDropCheck.service.js";
import { notify, studentUserId, termLabel } from "./notification.service.js";

// Add/drop requests (doctor meeting 2026-12-07, item 11; Omar: the advisor approves or
// rejects). The student sends a request that already passes the credit-limit check; the
// advisor assigned to the student decides. Approval is a record only (no registration
// write-back in Phase 1). The check is repeated at decision time, because the record can
// change between the request and the decision.

const COLUMNS = `r.id::int AS id, r.student_id::int AS student_id, r.academic_term_id::int AS academic_term_id,
  t.academic_year, t.term_type, r.status, r.student_note, r.decision_note,
  r.decided_by::int AS decided_by, r.decided_at, r.credits_before::float AS credits_before,
  r.credits_after::float AS credits_after, r.credit_limit::float AS credit_limit, r.created_at`;

const notAllowed = (check) =>
  new AppError(409, "ADD_DROP_NOT_ALLOWED", "This change is not allowed.", {
    problems: check.problems,
  });

async function withItems(rows) {
  if (!rows.length) return [];
  const { rows: items } = await query(
    `SELECT i.request_id::int AS request_id, i.course_id::int AS course_id, i.action,
            c.code AS course_code, c.title, c.credits::float AS credits
       FROM add_drop_request_item i JOIN course c ON c.id = i.course_id
      WHERE i.request_id = ANY($1::bigint[]) ORDER BY i.action, c.code`,
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => ({
    ...r,
    add: items.filter((i) => i.request_id === r.id && i.action === "add").map((c) => ({ course_id: c.course_id, course_code: c.course_code, title: c.title, credits: c.credits })),
    drop: items.filter((i) => i.request_id === r.id && i.action === "drop").map((c) => ({ course_id: c.course_id, course_code: c.course_code, title: c.title, credits: c.credits })),
  }));
}

const loadOne = async (id) =>
  (await withItems((await query(
    `SELECT ${COLUMNS} FROM add_drop_request r
       JOIN academic_term t ON t.id = r.academic_term_id
      WHERE r.id = $1`, [id])).rows))[0] ?? null;

// Student: send a request. 409 when a request is already open or the change is not allowed.
export async function createRequest(req, studentId, { add, drop, note }) {
  if (!add.length && !drop.length)
    throw new AppError(400, "VALIDATION_ERROR", "Choose at least one course to add or drop.");
  const check = await checkAddDrop(studentId, { add, drop });
  if (!check) throw new AppError(404, "NOT_FOUND", "There is no academic term yet.");
  if (check.allowed === false) throw notAllowed(check);
  let id;
  try {
    id = await transaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO add_drop_request
           (student_id, academic_term_id, student_note, credits_before, credits_after, credit_limit)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::int AS id`,
        [studentId, check.academic_term_id, note ?? null, check.registered_credits,
         check.credits_after, check.credit_limit?.max_credits ?? null],
      );
      const requestId = rows[0].id;
      await client.query(
        `INSERT INTO add_drop_request_item (request_id, course_id, action)
         SELECT $1::bigint, unnest($2::bigint[]), 'add' UNION ALL SELECT $1::bigint, unnest($3::bigint[]), 'drop'`,
        [requestId, [...new Set(add)], [...new Set(drop)]],
      );
      const { rows: advisor } = await client.query(
        "SELECT advisor_user_id::int AS id FROM advisor_assignment WHERE student_id = $1", [studentId]);
      await notify(client, advisor.map((a) => a.id), {
        type: "add_drop.requested",
        title: "Add/drop request",
        body: `A student asked to change their ${termLabel(check.term_type, check.academic_year)} registration.`,
        link: "/advisor/add-drop-requests",
        params: { request_id: requestId },
      });
      await recordAudit(client, req, "add_drop.requested",
        { type: "add_drop_request", id: requestId, label: `student ${studentId}` },
        "Add/drop request sent.", { details: { add, drop } });
      return requestId;
    });
  } catch (err) {
    if (err.code === "23505")
      throw new AppError(409, "ADD_DROP_PENDING", "You already have an open add/drop request.");
    throw err;
  }
  return loadOne(id);
}

export async function listMine(studentId) {
  const { rows } = await query(
    `SELECT ${COLUMNS} FROM add_drop_request r JOIN academic_term t ON t.id = r.academic_term_id
      WHERE r.student_id = $1 ORDER BY r.id DESC LIMIT 50`, [studentId]);
  return { items: await withItems(rows) };
}

export async function cancelMine(req, studentId, id) {
  await transaction(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE add_drop_request SET status = 'cancelled', decided_at = now()
        WHERE id = $1 AND student_id = $2 AND status = 'pending'`, [id, studentId]);
    if (!rowCount) throw new AppError(404, "NOT_FOUND", "No open request with this id.");
    await recordAudit(client, req, "add_drop.cancelled",
      { type: "add_drop_request", id, label: `student ${studentId}` }, "Add/drop request cancelled.");
  });
  return loadOne(id);
}

// Advisor: requests of the assigned students. status: pending | approved | rejected | cancelled.
export async function listForAdvisor(advisorId, { status }) {
  const { rows } = await query(
    `SELECT ${COLUMNS}, u.full_name AS student_name, s.id::int AS student_number
       FROM add_drop_request r
       JOIN advisor_assignment a ON a.student_id = r.student_id AND a.advisor_user_id = $1
       JOIN academic_term t ON t.id = r.academic_term_id
       JOIN student s ON s.id = r.student_id
       LEFT JOIN app_user u ON u.student_id = r.student_id
      WHERE ($2::text IS NULL OR r.status = $2)
      ORDER BY (r.status = 'pending') DESC, r.id DESC LIMIT 200`,
    [advisorId, status ?? null]);
  return { items: await withItems(rows) };
}

export async function decide(req, id, { decision, note }) {
  await transaction(async (client) => {
    const { rows } = await client.query(
      `SELECT r.id, r.student_id::int AS student_id, r.status, r.academic_term_id::int AS term_id
         FROM add_drop_request r
         JOIN advisor_assignment a ON a.student_id = r.student_id AND a.advisor_user_id = $2
        WHERE r.id = $1 FOR UPDATE OF r`, [id, req.user.id]);
    if (!rows.length) throw new AppError(403, "FORBIDDEN", "This request is not for one of your students.");
    const request = rows[0];
    if (request.status !== "pending")
      throw new AppError(409, "ADD_DROP_DECIDED", "This request was already decided or cancelled.");
    if (decision === "approved") {
      const { rows: items } = await client.query(
        "SELECT course_id::int AS course_id, action FROM add_drop_request_item WHERE request_id = $1", [id]);
      const check = await checkAddDrop(request.student_id, {
        add: items.filter((i) => i.action === "add").map((i) => i.course_id),
        drop: items.filter((i) => i.action === "drop").map((i) => i.course_id),
      });
      if (!check || check.academic_term_id !== request.term_id)
        throw new AppError(409, "ADD_DROP_STALE", "The student's registration term changed. Ask for a new request.");
      if (check.allowed === false) throw notAllowed(check);
    }
    await client.query(
      `UPDATE add_drop_request SET status = $2, decision_note = $3, decided_by = $4, decided_at = now()
        WHERE id = $1`, [id, decision, note ?? null, req.user.id]);
    const user = await studentUserId(client, request.student_id);
    await notify(client, [user], {
      type: `add_drop.${decision}`,
      severity: decision === "approved" ? "info" : "warning",
      title: decision === "approved" ? "Add/drop approved" : "Add/drop rejected",
      body: note ?? (decision === "approved" ? "Your advisor approved your add/drop request." : "Your advisor rejected your add/drop request."),
      link: "/student/add-drop",
      params: { request_id: id },
    });
    await recordAudit(client, req, `add_drop.${decision}`,
      { type: "add_drop_request", id, label: `student ${request.student_id}` },
      `Add/drop request ${decision}.`, { details: { note: note ?? null } });
  });
  return loadOne(id);
}
