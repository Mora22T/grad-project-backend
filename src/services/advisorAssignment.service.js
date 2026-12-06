import { query } from "../config/db.js";
import { transaction } from "../utils/transaction.js";
import { AppError } from "../utils/AppError.js";
import { orderBy } from "../utils/list.js";
import { recordAudit } from "./audit.service.js";
import { notify, studentUserId } from "./notification.service.js";

// Advisor assignment (Omar, 2026-11-29): one advisor per student, many students per
// advisor. Coordinators and admins add, move and remove students; every change is audited.
// Only Computer Science students are listed and assignable (the system is CS only).

export const STUDENT_SORT_COLUMNS = {
  university_id: "s.university_id",
  cohort_year: "s.cohort_year",
  bylaw_code: "b.code",
  advisor_name: "adv.full_name",
  assigned_at: "a.assigned_at",
};

// Active advisor accounts with how many students each has, by name.
export async function listAdvisors() {
  const { rows } = await query(
    `SELECT u.id::int AS id, u.username, u.full_name, u.staff_code,
            count(a.student_id)::int AS student_count
       FROM app_user u
       LEFT JOIN advisor_assignment a ON a.advisor_user_id = u.id
      WHERE u.role = 'advisor' AND u.is_active
      GROUP BY u.id
      ORDER BY u.full_name NULLS LAST, u.username`,
  );
  const unassigned = await query(
    `SELECT count(*)::int AS n FROM student s JOIN program p ON p.id = s.program_id AND p.code = 'CS'
      WHERE NOT EXISTS (SELECT 1 FROM advisor_assignment a WHERE a.student_id = s.id)`,
  );
  return { items: rows, unassigned_student_count: unassigned.rows[0].n };
}

// One page of CS students with their advisor. Filters: q (university ID or name),
// advisor_id, unassigned=true, assigned=true, bylaw_code.
export async function listAssignmentStudents(filters) {
  const where = ["p.code = 'CS'"];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace("?", `$${params.length}`));
  };
  if (filters.q) {
    params.push(`%${filters.q}%`);
    const n = params.length;
    where.push(`(s.university_id ILIKE $${n} OR su.full_name ILIKE $${n})`);
  }
  if (filters.advisor_id) add("a.advisor_user_id = ?", filters.advisor_id);
  if (filters.unassigned) where.push("a.student_id IS NULL");
  if (filters.assigned) where.push("a.student_id IS NOT NULL");
  if (filters.bylaw_code) add("b.code = ?", filters.bylaw_code);
  const from = `
      FROM student s
      JOIN program p ON p.id = s.program_id
      JOIN bylaw b ON b.id = s.bylaw_id
      LEFT JOIN track t ON t.id = s.track_id
      LEFT JOIN app_user su ON su.student_id = s.id
      LEFT JOIN advisor_assignment a ON a.student_id = s.id
      LEFT JOIN app_user adv ON adv.id = a.advisor_user_id
     WHERE ${where.join(" AND ")}`;
  const total = await query(`SELECT count(*)::int AS n ${from}`, params);
  const { rows } = await query(
    `SELECT s.id::int AS student_id, s.university_id, su.full_name AS student_name,
            s.cohort_year, b.code AS bylaw_code, t.code AS track_code,
            a.advisor_user_id::int AS advisor_id, adv.username AS advisor_username,
            adv.full_name AS advisor_name, a.assigned_at
       ${from}
      ORDER BY ${orderBy(filters.sort, STUDENT_SORT_COLUMNS, "s.id")}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filters.page_size, (filters.page - 1) * filters.page_size],
  );
  return {
    items: rows,
    total: total.rows[0].n,
    page: filters.page,
    page_size: filters.page_size,
  };
}

const fieldError = (path, message) =>
  new AppError(400, "VALIDATION_FAILED", message, [
    { path, message, code: "invalid" },
  ]);

// Refuses ids that are not CS students; returns the found rows (id, university_id).
async function csStudents(client, studentIds) {
  const { rows } = await client.query(
    `SELECT s.id::int AS id, s.university_id FROM student s
       JOIN program p ON p.id = s.program_id AND p.code = 'CS'
      WHERE s.id = ANY($1::bigint[])`,
    [studentIds],
  );
  if (rows.length !== studentIds.length) {
    const found = new Set(rows.map((row) => row.id));
    const missing = studentIds.filter((id) => !found.has(id));
    throw fieldError(
      "student_ids",
      `Not Computer Science students: ${missing.join(", ")}.`,
    );
  }
  return rows;
}

// Tells the student, the new advisor and (when the student moved) the previous advisor.
// The student hears only if they have signed in once, because their account exists then.
async function notifyAssignment(client, advisor, student, previousAdvisorId) {
  const { rows } = await client.query(
    `SELECT s.university_id, u.full_name AS student_name FROM student s
       LEFT JOIN app_user u ON u.student_id = s.id WHERE s.id = $1`,
    [student],
  );
  const { university_id, student_name } = rows[0];
  const name = student_name ?? university_id;
  const action = previousAdvisorId == null ? "assigned" : "transferred";
  const advisor_name = advisor.full_name ?? advisor.username;
  const shared = { student_id: student, student_name: name, university_id, advisor_name };
  await notify(client, [await studentUserId(client, student)], {
    type: "advisor_assignment",
    title: action === "assigned" ? "Academic advisor assigned" : "Academic advisor changed",
    body: `${advisor_name} is now your academic advisor.`,
    params: { ...shared, audience: "student", action },
  });
  await notify(client, [advisor.id], {
    type: "advisor_assignment",
    title: action === "assigned" ? "Student assigned to your caseload" : "Student transferred to your caseload",
    body: `${name} (${university_id}) was ${action === "assigned" ? "assigned" : "transferred"} to your caseload.`,
    link: `/advisor/students/${student}`,
    params: { ...shared, audience: "advisor", action },
  });
  if (previousAdvisorId != null) {
    await notify(client, [previousAdvisorId], {
      type: "advisor_assignment",
      title: "Student transferred from your caseload",
      body: `${name} (${university_id}) is no longer assigned to your caseload.`,
      params: { ...shared, audience: "previous_advisor", action },
    });
  }
}

// PUT /api/advisor-assignments: gives these students to this advisor. Students who had
// another advisor move; students already with this advisor stay as they are.
export async function assignStudents(req, { advisor_id, student_ids }) {
  return transaction(async (client) => {
    const { rows: advisors } = await client.query(
      "SELECT id::int AS id, username, full_name FROM app_user WHERE id = $1 AND role = 'advisor' AND is_active",
      [advisor_id],
    );
    const advisor = advisors[0];
    if (!advisor)
      throw fieldError("advisor_id", "This is not an active advisor account.");
    await csStudents(client, student_ids);
    const { rows: before } = await client.query(
      `SELECT student_id::int AS student_id, advisor_user_id::int AS advisor_id
         FROM advisor_assignment WHERE student_id = ANY($1::bigint[]) FOR UPDATE`,
      [student_ids],
    );
    const previous = new Map(
      before.map((row) => [row.student_id, row.advisor_id]),
    );
    const added = student_ids.filter((id) => !previous.has(id));
    const moved = student_ids.filter(
      (id) => previous.has(id) && previous.get(id) !== advisor.id,
    );
    const changed = [...added, ...moved];
    if (changed.length) {
      await client.query(
        `INSERT INTO advisor_assignment (student_id, advisor_user_id, assigned_by_user_id)
         SELECT unnest($1::bigint[]), $2, $3
         ON CONFLICT (student_id) DO UPDATE
           SET advisor_user_id = EXCLUDED.advisor_user_id,
               assigned_by_user_id = EXCLUDED.assigned_by_user_id,
               assigned_at = now()`,
        [changed, advisor.id, req.user.id],
      );
      await recordAudit(
        client,
        req,
        "advisor.assigned",
        { type: "app_user", id: advisor.id, label: advisor.username },
        `${changed.length} student(s) assigned to ${advisor.full_name ?? advisor.username}.`,
        {
          details: {
            added,
            moved: moved.map((id) => ({
              student_id: id,
              from_advisor_id: previous.get(id),
            })),
          },
        },
      );
    }
    for (const id of changed) {
      await notifyAssignment(client, advisor, id, previous.get(id) ?? null);
    }
    return {
      advisor_id: advisor.id,
      added: added.length,
      moved: moved.length,
      unchanged: student_ids.length - changed.length,
    };
  });
}

// POST /api/advisor-assignments/unassign: removes these students from their advisor.
export async function unassignStudents(req, { student_ids }) {
  return transaction(async (client) => {
    const { rows } = await client.query(
      `DELETE FROM advisor_assignment WHERE student_id = ANY($1::bigint[])
       RETURNING student_id::int AS student_id, advisor_user_id::int AS advisor_id`,
      [student_ids],
    );
    for (const row of rows) {
      const {
        rows: [student],
      } = await client.query(
        `SELECT s.university_id, u.full_name AS student_name FROM student s
           LEFT JOIN app_user u ON u.student_id = s.id WHERE s.id = $1`,
        [row.student_id],
      );
      const name = student.student_name ?? student.university_id;
      await notify(client, [row.advisor_id], {
        type: "advisor_assignment",
        title: "Student removed from your caseload",
        body: `${name} (${student.university_id}) is no longer assigned to your caseload.`,
        params: {
          audience: "previous_advisor",
          action: "unassigned",
          student_id: row.student_id,
          student_name: name,
          university_id: student.university_id,
        },
      });
    }
    if (rows.length) {
      await recordAudit(
        client,
        req,
        "advisor.unassigned",
        { type: "student", id: null, label: `${rows.length} student(s)` },
        `${rows.length} student(s) removed from their advisor.`,
        { details: { removed: rows } },
      );
    }
    return {
      removed: rows.length,
      not_assigned: student_ids.length - rows.length,
    };
  });
}
