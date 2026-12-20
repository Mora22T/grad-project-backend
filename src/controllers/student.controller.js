import { getSavedPlan } from "../services/studentPlanStore.service.js";
import { createRequest, listMine, cancelMine } from "../services/addDropRequest.service.js";
import { z } from "zod";
import { customPlan } from "../services/customPlan.service.js";
import { checkAddDrop } from "../services/addDropCheck.service.js";
import { studentPlanProgress } from "../services/studentPlanProgress.service.js";
import { getAcademicRecord } from "../services/student.service.js";
import {
  MY_COURSE_SORTS,
  OFFERING_SORTS,
  expectedOffering,
  expectedOfferings,
  myCourses,
  studentDashboard,
} from "../services/studentViews.service.js";
import { AppError } from "../utils/AppError.js";
import { optionalFilter } from "../utils/list.js";

// GET /api/student/academic-data: the signed-in student's own record.
// The student always comes from the session (app_user.student_id), never from the request.
export async function academicData(req, res) {
  const record = req.user.student_id
    ? await getAcademicRecord(req.user.student_id)
    : null;
  if (!record) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "This account is not linked to a student.",
    );
  }
  res.json(record);
}

const id = z.coerce.number().int().positive();
const bool = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === "true"));
const pageFields = (sorts, defaultSort) => ({
  sort: z.enum(sorts.flatMap((s) => [s, `-${s}`])).default(defaultSort),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
});
const shared = {
  academic_term_id: id.optional(),
  q: z.string().trim().max(100).optional(),
  plan_status: optionalFilter(),
  eligibility: optionalFilter(),
  decision_status: optionalFilter(),
  expected_for_me: bool,
};

export const myCoursesQuerySchema = z.strictObject({
  ...shared,
  ...pageFields(MY_COURSE_SORTS, "plan_order"),
});
export const expectedOfferingsQuerySchema = z.strictObject({
  ...shared,
  on_my_plan: bool,
  ...pageFields(OFFERING_SORTS, "code"),
});
export const termQuerySchema = z.strictObject({
  academic_term_id: id.optional(),
});

// The signed-in student's id, or 403 for an account with no student row.
function studentOf(req) {
  if (!req.user.student_id) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "This account is not linked to a student.",
    );
  }
  return Number(req.user.student_id);
}

const noTerm = () =>
  new AppError(404, "NOT_FOUND", "There is no academic term yet.");

// GET /api/student/my-courses
export async function getMyCourses(req, res) {
  res.json(
    (await myCourses(studentOf(req), req.validatedQuery)) ?? throwIt(noTerm()),
  );
}

export const addDropSchema = z.strictObject({
  add: z.array(id).max(10).default([]),
  drop: z.array(id).max(10).default([]),
});

// POST /api/student/add-drop/check: read-only credit-limit check of a proposed add/drop.
export async function checkMyAddDrop(req, res) {
  res.json(await checkAddDrop(studentOf(req), req.body));
}

export const addDropRequestSchema = z.strictObject({
  add: z.array(id).max(10).default([]),
  drop: z.array(id).max(10).default([]),
  note: z.string().trim().max(500).optional(),
});

export const postAddDropRequest = async (req, res) =>
  res.status(201).json(await createRequest(req, studentOf(req), req.body));
export const getMyAddDropRequests = async (req, res) => res.json(await listMine(studentOf(req)));
export const cancelAddDropRequest = async (req, res) => {
  const requestId = id.safeParse(req.params.id);
  if (!requestId.success) throw new AppError(404, "NOT_FOUND", "Unknown request.");
  res.json(await cancelMine(req, studentOf(req), requestId.data));
};

// GET /api/student/saved-plan: the plan the advisor saved, or { saved: false }.
export async function getMySavedPlan(req, res) {
  res.json((await getSavedPlan(studentOf(req))) ?? { saved: false });
}

// GET /api/student/custom-plan: the student's own term-by-term plan.
export async function getMyCustomPlan(req, res) {
  res.json((await customPlan(studentOf(req))) ?? throwIt(noTerm()));
}

// GET /api/student/plan: the plan sheet with the student's own progress.
export async function getMyPlan(req, res) {
  res.json(await studentPlanProgress(studentOf(req)));
}

// GET /api/student/expected-offerings
export async function getExpectedOfferings(req, res) {
  res.json(
    (await expectedOfferings(studentOf(req), req.validatedQuery)) ??
      throwIt(noTerm()),
  );
}

// GET /api/student/expected-offerings/:courseId (404 outside the student's bylaw)
export async function getExpectedOffering(req, res) {
  const courseId = id.safeParse(req.params.courseId);
  const result = courseId.success
    ? await expectedOffering(
        studentOf(req),
        courseId.data,
        req.validatedQuery.academic_term_id,
      )
    : null;
  if (!result)
    throw new AppError(404, "NOT_FOUND", "This course is not in your bylaw.");
  res.json(result);
}

// GET /api/student/dashboard
export async function getStudentDashboard(req, res) {
  res.json(
    (await studentDashboard(
      studentOf(req),
      req.validatedQuery.academic_term_id,
    )) ?? throwIt(noTerm()),
  );
}

function throwIt(error) {
  throw error;
}
