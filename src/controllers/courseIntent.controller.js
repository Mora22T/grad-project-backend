import { z } from "zod";
import { AppError } from "../utils/AppError.js";
import { assertAssigned } from "../services/advisor.service.js";
import { MAX_INTENT_COURSES, getIntent, intentCounts, saveIntent } from "../services/courseIntent.service.js";

const id = z.coerce.number().int().positive();

export const intentQuerySchema = z.strictObject({ academic_term_id: id.optional() });
export const intentBodySchema = z.strictObject({
  academic_term_id: z.number().int().positive(),
  course_ids: z.array(z.number().int().positive()).max(MAX_INTENT_COURSES),
});
export const intentCountsQuerySchema = z.strictObject({ academic_term_id: id });

function studentOf(req) {
  if (!req.user.student_id) throw new AppError(403, "FORBIDDEN", "This account is not linked to a student.");
  return Number(req.user.student_id);
}

async function assignedStudent(req) {
  const parsed = id.safeParse(req.params.studentId);
  if (!parsed.success) throw new AppError(404, "NOT_FOUND", "Unknown student.");
  await assertAssigned(req.user.id, parsed.data);
  return parsed.data;
}

// GET/PUT /api/student/intents
export const getStudentIntent = async (req, res) =>
  res.json(await getIntent(studentOf(req), req.validatedQuery.academic_term_id));
export const putStudentIntent = async (req, res) =>
  res.json(await saveIntent(req, studentOf(req), req.body, "student"));

// GET/PUT /api/advisor/students/:studentId/intents (assigned students only)
export const getAdvisorIntent = async (req, res) =>
  res.json(await getIntent(await assignedStudent(req), req.validatedQuery.academic_term_id));
export const putAdvisorIntent = async (req, res) =>
  res.json(await saveIntent(req, await assignedStudent(req), req.body, "advisor"));

// GET /api/coordinator/intents?academic_term_id=
export const getIntentCounts = async (req, res) =>
  res.json(await intentCounts(req.validatedQuery.academic_term_id));
