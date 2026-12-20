// Next-term intent (2026-12-20): the courses a student says they will take in a coming term, saved by the student or
// by their assigned advisor. Shown to the coordinator beside the forecast, never mixed into it: no realization rate
// exists until a term with intents has registrations (then intent x rate can be measured in the backtest).
import { query } from "../config/db.js";
import { AppError } from "../utils/AppError.js";
import { transaction } from "../utils/transaction.js";
import { recordAudit } from "./audit.service.js";
import { buildStudentPlan, resolvePlanningTerm } from "./studentPlan.service.js";

export const MAX_INTENT_COURSES = 12;

const invalid = (message, path = "course_ids") =>
  new AppError(400, "VALIDATION_FAILED", message, [{ path, message, code: "invalid" }]);

// A term is open for intents while no grade of it is final (no enrollment in it with a result yet).
async function isOpen(termId) {
  const { rows } = await query(
    "SELECT NOT EXISTS (SELECT 1 FROM enrollment WHERE academic_term_id = $1 AND attempt_state <> 'active') AS open",
    [termId],
  );
  return rows[0].open;
}

async function termOf(termId) {
  const term = await resolvePlanningTerm(termId);
  if (!term) throw new AppError(404, "NOT_FOUND", "There is no academic term yet.");
  return term;
}

/** The student's intent for a term (default: the planning term) and the courses they may choose from. */
export async function getIntent(studentId, termId) {
  const term = await termOf(termId);
  const plan = await buildStudentPlan(studentId, term);
  if (!plan) throw new AppError(404, "NOT_FOUND", "No student with that id.");
  const { rows } = await query(
    `SELECT i.course_id::int AS course_id, i.source, i.created_at
       FROM student_course_intent i WHERE i.student_id = $1 AND i.academic_term_id = $2 ORDER BY i.course_id`,
    [studentId, term.id],
  );
  return {
    term: { id: term.id, academic_year: term.academic_year, term_type: term.term_type },
    open: await isOpen(term.id),
    max_courses: MAX_INTENT_COURSES,
    selected: rows,
    // The remaining courses of the student's plan sheet. Elective-box picks are not offered yet.
    options: plan.items.map((item) => ({
      course_id: item.course_id,
      code: item.code,
      title: item.title,
      credits: item.credits,
      plan_status: item.plan_status,
      eligibility: item.eligibility,
    })),
  };
}

/** Replaces the student's intent for one term. `source` is student or advisor; the caller has checked access. */
export async function saveIntent(req, studentId, { academic_term_id: termId, course_ids: courseIds }, source) {
  const term = await termOf(termId);
  if (!(await isOpen(term.id))) throw invalid("This term already has results: intents are only for coming terms.", "academic_term_id");
  const ids = [...new Set(courseIds)];
  if (ids.length > MAX_INTENT_COURSES) throw invalid(`At most ${MAX_INTENT_COURSES} courses.`);
  const plan = await buildStudentPlan(studentId, term);
  if (!plan) throw new AppError(404, "NOT_FOUND", "No student with that id.");
  const { rows: status } = await query("SELECT status FROM student WHERE id = $1", [studentId]);
  if (status[0]?.status !== "active") {
    throw new AppError(403, "HISTORICAL_RECORDS_ONLY", "This student has left the program: only historical records are available.");
  }
  const allowed = new Set(plan.items.map((item) => item.course_id));
  const outside = ids.filter((id) => !allowed.has(id));
  if (outside.length) throw invalid(`Not a remaining course of the student's plan: ${outside.join(", ")}.`);
  await transaction(async (client) => {
    await client.query("DELETE FROM student_course_intent WHERE student_id = $1 AND academic_term_id = $2", [studentId, term.id]);
    for (const courseId of ids) {
      await client.query(
        `INSERT INTO student_course_intent (student_id, academic_term_id, course_id, source, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [studentId, term.id, courseId, source, req.user.id],
      );
    }
    await recordAudit(
      client,
      req,
      "course_intent.saved",
      { type: "student", id: studentId, label: String(studentId) },
      `Saved ${ids.length} intended course(s) for term ${term.id} (${source}).`,
      { details: { academic_term_id: term.id, course_ids: ids, source } },
    );
  });
  return getIntent(studentId, term.id);
}

/** Intent counts for a term, per course, for the coordinator. */
export async function intentCounts(termId) {
  const { rows } = await query(
    `SELECT i.course_id::int AS course_id, c.code AS course_code, c.title AS course_title, count(*)::int AS intent_count
       FROM student_course_intent i JOIN course c ON c.id = i.course_id
       JOIN student s ON s.id = i.student_id AND s.status = 'active'
      WHERE i.academic_term_id = $1 GROUP BY 1, 2, 3 ORDER BY c.code`,
    [termId],
  );
  const { rows: totals } = await query(
    `SELECT (SELECT count(DISTINCT i.student_id)::int FROM student_course_intent i JOIN student s ON s.id = i.student_id
               AND s.status = 'active' WHERE i.academic_term_id = $1) AS students_with_intent,
            (SELECT count(*)::int FROM student s JOIN program p ON p.id = s.program_id AND p.code = 'CS'
              WHERE s.status = 'active') AS active_cs_students`,
    [termId],
  );
  return { academic_term_id: termId, ...totals[0], items: rows };
}
