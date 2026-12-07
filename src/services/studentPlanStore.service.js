import { query } from "../config/db.js";
import { transaction } from "../utils/transaction.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "./audit.service.js";
import { customPlan } from "./customPlan.service.js";
import { notify, studentUserId } from "./notification.service.js";

// Stored custom plan (doctor meeting 2026-12-07, item 13). The engine in customPlan.service.js
// proposes; the assigned advisor saves it as it is or edits it, and the student reads it.
// A saved plan is data the advisor owns: nothing recomputes it behind their back.

const ELECTIVE_CREDITS = 3;

const forbidden = () => new AppError(403, "FORBIDDEN", "This student is not assigned to you.");

// The advisor must be assigned to the student, and the student must still be active.
async function assertAdvisorOf(advisorId, studentId) {
  const { rows } = await query(
    `SELECT s.status FROM advisor_assignment a JOIN student s ON s.id = a.student_id
      WHERE a.advisor_user_id = $1 AND a.student_id = $2`, [advisorId, studentId]);
  if (!rows.length) throw forbidden();
  if (rows[0].status !== "active")
    throw new AppError(403, "HISTORICAL_RECORDS_ONLY",
      "This student has left the program: only historical records are available.");
}

export async function getSavedPlan(studentId) {
  const { rows: plans } = await query(
    `SELECT id::int AS id, source, reasons, cgpa_at_save::float AS cgpa_at_save, created_at, updated_at,
            updated_by::int AS updated_by
       FROM student_plan WHERE student_id = $1`, [studentId]);
  if (!plans.length) return null;
  const { rows } = await query(
    `SELECT p.academic_year, p.term_type, p.slot_kind, p.course_id::int AS course_id,
            c.code, c.title, COALESCE(c.credits, $2)::float AS credits
       FROM student_plan_slot p LEFT JOIN course c ON c.id = p.course_id
      WHERE p.student_plan_id = $1
      ORDER BY p.academic_year, CASE p.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END, p.position`,
    [plans[0].id, ELECTIVE_CREDITS]);
  const terms = [];
  for (const r of rows) {
    let t = terms.find((x) => x.academic_year === r.academic_year && x.term_type === r.term_type);
    if (!t) terms.push((t = { academic_year: r.academic_year, term_type: r.term_type, credits: 0, courses: [] }));
    t.courses.push({ kind: r.slot_kind, course_id: r.course_id, code: r.code, title: r.title, credits: r.credits });
    t.credits += r.credits;
  }
  const last = terms.at(-1);
  return {
    saved: true,
    source: plans[0].source,
    reasons: plans[0].reasons,
    cgpa_at_save: plans[0].cgpa_at_save,
    updated_at: plans[0].updated_at,
    updated_by: plans[0].updated_by, terms,
    projected_graduation: last ? { academic_year: last.academic_year, term_type: last.term_type } : null,
  };
}

const slotRows = (terms) =>
  terms.flatMap((t) =>
    t.courses.map((c, i) => ({
      academic_year: t.academic_year, term_type: t.term_type, position: i + 1,
      slot_kind: c.course_id == null ? "elective" : "course", course_id: c.course_id ?? null,
    })));

async function writePlan(req, studentId, { terms, source, reasons, cgpa }) {
  const { rows: stu } = await query("SELECT bylaw_id::int AS bylaw_id FROM student WHERE id = $1", [studentId]);
  const ids = terms.flatMap((t) => t.courses.map((c) => c.course_id)).filter((id) => id != null);
  if (new Set(ids).size !== ids.length)
    throw new AppError(400, "VALIDATION_ERROR", "A course can be planned only once.");
  if (ids.length) {
    const { rows } = await query("SELECT id::int AS id FROM course WHERE id = ANY($1::bigint[]) AND bylaw_id = $2", [ids, stu[0].bylaw_id]);
    if (rows.length !== ids.length)
      throw new AppError(400, "VALIDATION_ERROR", "Every course must belong to the student's bylaw.");
  }
  const slots = slotRows(terms);
  await transaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO student_plan (student_id, bylaw_id, source, reasons, cgpa_at_save, created_by, updated_by)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $6)
       ON CONFLICT (student_id) DO UPDATE SET source = EXCLUDED.source, reasons = EXCLUDED.reasons,
         cgpa_at_save = EXCLUDED.cgpa_at_save, updated_by = EXCLUDED.updated_by, updated_at = now()
       RETURNING id::int AS id`,
      [studentId, stu[0].bylaw_id, source, JSON.stringify(reasons ?? []), cgpa ?? null, req.user.id]);
    const planId = rows[0].id;
    await client.query("DELETE FROM student_plan_slot WHERE student_plan_id = $1", [planId]);
    if (slots.length)
      await client.query(
        `INSERT INTO student_plan_slot (student_plan_id, academic_year, term_type, position, slot_kind, course_id)
         SELECT $1, * FROM unnest($2::int[], $3::text[], $4::int[], $5::text[], $6::bigint[])`,
        [planId, slots.map((s) => s.academic_year), slots.map((s) => s.term_type), slots.map((s) => s.position),
         slots.map((s) => s.slot_kind), slots.map((s) => s.course_id)]);
    const user = await studentUserId(client, studentId);
    await notify(client, [user], {
      type: "student_plan.saved",
      title: "Your study plan was updated",
      body: "Your advisor saved a plan for your remaining terms.",
      link: "/student/custom-plan",
      params: { student_plan_id: planId },
    });
    await recordAudit(client, req, "student_plan.saved",
      { type: "student_plan", id: planId, label: `student ${studentId}` },
      `Custom plan saved (${source}).`, { details: { terms: terms.length, courses: ids.length } });
  });
  return getSavedPlan(studentId);
}

// Advisor: store the engine's current proposal as the student's plan.
export async function saveEnginePlan(req, studentId) {
  await assertAdvisorOf(req.user.id, studentId);
  const plan = await customPlan(studentId);
  if (!plan?.has_template)
    throw new AppError(409, "NO_PLAN", "This student has no plan sheet to build a custom plan from.");
  return writePlan(req, studentId, { terms: plan.terms, source: "engine", reasons: plan.reasons, cgpa: plan.cgpa });
}

// Advisor: replace the whole plan with the advisor's own edit.
export async function replacePlan(req, studentId, terms) {
  await assertAdvisorOf(req.user.id, studentId);
  const existing = await getSavedPlan(studentId);
  return writePlan(req, studentId, { terms, source: "advisor", reasons: existing?.reasons ?? [], cgpa: existing?.cgpa_at_save });
}

export async function deletePlan(req, studentId) {
  await assertAdvisorOf(req.user.id, studentId);
  await transaction(async (client) => {
    const { rowCount } = await client.query("DELETE FROM student_plan WHERE student_id = $1", [studentId]);
    if (!rowCount) throw new AppError(404, "NOT_FOUND", "This student has no saved plan.");
    await recordAudit(client, req, "student_plan.deleted",
      { type: "student_plan", id: studentId, label: `student ${studentId}` }, "Saved custom plan removed.");
  });
  return { deleted: true };
}

// Advisor: read the saved plan of an assigned student (any status: history stays readable).
export async function advisorSavedPlan(advisorId, studentId) {
  const { rows } = await query(
    "SELECT 1 FROM advisor_assignment WHERE advisor_user_id = $1 AND student_id = $2", [advisorId, studentId]);
  if (!rows.length) throw forbidden();
  return getSavedPlan(studentId);
}
