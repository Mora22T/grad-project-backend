import { z } from "zod";
import {
  COURSE_SORT_FIELDS,
  createForecastRun,
  exportForecastCsv,
  getForecastCourseDetail,
  listForecastCourses,
  listForecastRuns,
} from "../services/forecastRulesEngine.service.js";
import { AppError } from "../utils/AppError.js";
import { listFields, optionalFilter } from "../utils/list.js";

const positiveId = z.coerce.number().int().positive();
const uuid = z.string().uuid();
// "true"/"false" from the query string; anything else is refused.
const flag = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === "true"));

export const createForecastRunSchema = z.strictObject({
  targetTermId: positiveId,
  informationCutoffTermId: positiveId,
});

export const forecastRunsQuerySchema = z.strictObject({
  termId: positiveId,
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

export const forecastCoursesQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  bylaw_code: optionalFilter(),
  method: z
    .enum(["rates", "simple_count", "all", ""])
    .optional()
    .transform((value) =>
      value === "all" || value === "" ? undefined : value,
    ),
  is_incomplete: flag,
  decision_status: z
    .enum(["decided", "pending", "all", ""])
    .optional()
    .transform((value) =>
      value === "all" || value === "" ? undefined : value,
    ),
  has_unresolved: flag,
  ...listFields(
    Object.fromEntries(COURSE_SORT_FIELDS.map((field) => [field, field])),
    "course_code",
    100,
  ),
});

export const forecastExportQuerySchema = z.strictObject({
  termId: positiveId,
  runId: uuid.optional(),
});

export const forecastRunParamsSchema = z.strictObject({
  runId: uuid,
});

export const forecastCourseParamsSchema = z.strictObject({
  runId: uuid,
  courseId: positiveId,
});

export async function postForecastRun(req, res) {
  const result = await createForecastRun(req.body);
  res.status(201).json(result);
}

export async function getForecastRuns(req, res) {
  res.json(await listForecastRuns(req.validatedQuery));
}

export async function getForecastRunCourses(req, res) {
  const { runId } = forecastRunParamsSchema.parse(req.params);
  const page = await listForecastCourses(runId, req.validatedQuery);
  if (!page) {
    throw new AppError(
      404,
      "FORECAST_RUN_NOT_FOUND",
      "No forecast run exists with that id.",
    );
  }
  res.json({ forecast_run_id: runId, ...page });
}

export async function getForecastRunCourseDetail(req, res) {
  const { runId, courseId } = forecastCourseParamsSchema.parse(req.params);
  const item = await getForecastCourseDetail(runId, courseId);
  if (!item) {
    throw new AppError(
      404,
      "FORECAST_COURSE_NOT_FOUND",
      "That course does not belong to the requested forecast run.",
    );
  }
  res.json(item);
}

export async function getForecastExport(req, res) {
  const csv = await exportForecastCsv(req.validatedQuery);
  res
    .type("text/csv; charset=utf-8")
    .set("Content-Disposition", 'attachment; filename="forecast-runs.csv"')
    .send(csv);
}
