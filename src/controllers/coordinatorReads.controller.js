import { z } from "zod";
import {
  HISTORY_SORT_FIELDS,
  advisorRules,
  bylawReference,
  coordinatorTerms,
  courseRules,
  decisionHistory,
  setPlanningTerm,
  studyPlanBaseline,
  studyPlanBaselineTemplate,
} from "../services/coordinatorReads.service.js";
import { AppError } from "../utils/AppError.js";
import { listFields, optionalFilter } from "../utils/list.js";

const id = z.coerce.number().int().positive();

export const decisionHistoryQuerySchema = z.strictObject({
  termId: id.optional(),
  course_id: id.optional(),
  action: z
    .enum(["created", "updated", "all", ""])
    .optional()
    .transform((value) =>
      value === "all" || value === "" ? undefined : value,
    ),
  actor_name: optionalFilter(200),
  bylaw_code: optionalFilter(),
  q: z.string().trim().max(100).optional(),
  ...listFields(
    Object.fromEntries(HISTORY_SORT_FIELDS.map((f) => [f, f])),
    "-occurred_at",
  ),
});

export const planningTermSchema = z.strictObject({ term_id: id });

export const putPlanningTerm = async (req, res) =>
  res.json(await setPlanningTerm(req, req.body.term_id));

export const getCourseRules = async (req, res) =>
  res.json(await courseRules(id.parse(req.params.courseId)));

export const getCoordinatorTerms = async (req, res) =>
  res.json(await coordinatorTerms());

export const getBylawReference = async (req, res) =>
  res.json(await bylawReference());

export const getAdvisorRules = async (req, res) => res.json(await advisorRules());

export const getStudyPlanBaseline = async (req, res) =>
  res.json(await studyPlanBaseline());

export async function getStudyPlanBaselineTemplate(req, res) {
  const template = await studyPlanBaselineTemplate(
    id.parse(req.params.templateId),
  );
  if (!template)
    throw new AppError(404, "NOT_FOUND", "Plan template not found.");
  res.json(template);
}

export const getDecisionHistory = async (req, res) =>
  res.json(await decisionHistory(req.validatedQuery));
