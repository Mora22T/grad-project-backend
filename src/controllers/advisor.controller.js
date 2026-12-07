import { listForAdvisor, decide } from "../services/addDropRequest.service.js";
import { z } from "zod";
import {
  OFFERING_SORTS,
  STUDENT_SORTS,
  advisorDashboard,
  advisorOffering,
  advisorOfferings,
  advisorStudent,
  advisorAddDropCheck,
  advisorCustomPlan,
  advisorExpectedGraduation,
  advisorStudentPlan,
  advisorStudentCourses,
  advisorStudents,
} from "../services/advisor.service.js";
import { AppError } from "../utils/AppError.js";
import { optionalFilter } from "../utils/list.js";

// Advisor reads (Omar, 2026-11-29). The advisor is always the session user.

const id = z.coerce.number().int().positive();
const bool = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === "true"));
const pageFields = (sorts, defaultSort) => ({
  sort: z.enum(sorts.flatMap((s) => [s, `-${s}`])).default(defaultSort),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(10),
});

// The dashboard pages only the progress list; attention shows the first few flagged students.
export const advisorDashboardQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(50).default(10),
});
export const advisorStudentsQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  bylaw: optionalFilter(),
  standing: optionalFilter(),
  flag: optionalFilter(),
  ...pageFields(STUDENT_SORTS, "university_id"),
});
export const advisorCoursesQuerySchema = z.strictObject({
  academic_term_id: id.optional(),
  eligibility: optionalFilter(),
  projection: optionalFilter(),
});
export const advisorOfferingsQuerySchema = z.strictObject({
  academic_term_id: id.optional(),
  q: z.string().trim().max(100).optional(),
  bylaw: optionalFilter(),
  method: optionalFilter(),
  decision_status: optionalFilter(),
  is_incomplete: bool,
  relevant: bool,
  ...pageFields(OFFERING_SORTS, "code"),
});
export const advisorOfferingQuerySchema = z.strictObject({
  academic_term_id: id.optional(),
});

const param = (value, what) => {
  const parsed = id.safeParse(value);
  if (!parsed.success) throw new AppError(404, "NOT_FOUND", `Unknown ${what}.`);
  return parsed.data;
};

export const getAdvisorDashboard = async (req, res) =>
  res.json(await advisorDashboard(req.user, req.validatedQuery));

export const getAdvisorStudents = async (req, res) =>
  res.json(await advisorStudents(req.user.id, req.validatedQuery));

export const getAdvisorStudent = async (req, res) =>
  res.json(
    await advisorStudent(req.user.id, param(req.params.studentId, "student")),
  );

export const checkAdvisorStudentAddDrop = async (req, res) =>
  res.json(
    await advisorAddDropCheck(
      req.user.id,
      param(req.params.studentId, "student"),
      req.body,
    ),
  );

export const getAdvisorStudentCustomPlan = async (req, res) =>
  res.json(
    await advisorCustomPlan(req.user.id, param(req.params.studentId, "student")),
  );

export const getAdvisorStudentExpectedGraduation = async (req, res) =>
  res.json(
    await advisorExpectedGraduation(req.user.id, param(req.params.studentId, "student")),
  );

export const getAdvisorStudentPlan = async (req, res) =>
  res.json(
    await advisorStudentPlan(req.user.id, param(req.params.studentId, "student")),
  );

export const getAdvisorStudentCourses = async (req, res) =>
  res.json(
    await advisorStudentCourses(
      req.user.id,
      param(req.params.studentId, "student"),
      req.validatedQuery,
    ),
  );

export const getAdvisorOfferings = async (req, res) =>
  res.json(await advisorOfferings(req.user.id, req.validatedQuery));

export async function getAdvisorOffering(req, res) {
  const result = await advisorOffering(
    req.user.id,
    param(req.params.courseId, "course"),
    req.validatedQuery.academic_term_id,
  );
  if (!result) throw new AppError(404, "NOT_FOUND", "Unknown course.");
  res.json(result);
}

export const addDropRequestsQuerySchema = z.strictObject({
  status: z.enum(["pending", "approved", "rejected", "cancelled"]).optional(),
});
export const addDropDecisionSchema = z.strictObject({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(500).optional(),
});
export const getAddDropRequests = async (req, res) =>
  res.json(await listForAdvisor(req.user.id, req.validatedQuery));
export const decideAddDropRequest = async (req, res) =>
  res.json(await decide(req, param(req.params.id, "request"), req.body));
