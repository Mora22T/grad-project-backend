import { z } from "zod";
import {
  createForecastRun,
  getForecastCourseDetail,
  listForecastCourses,
  listForecastRuns,
} from "../services/forecastRulesEngine.service.js";
import { AppError } from "../utils/AppError.js";

const positiveId = z.coerce.number().int().positive();
const uuid = z.string().uuid();

export const createForecastRunSchema = z.strictObject({
  targetTermId: positiveId,
  informationCutoffTermId: positiveId,
});

export const forecastRunsQuerySchema = z.strictObject({
  termId: positiveId,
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
  const items = await listForecastRuns(req.validatedQuery);
  res.json({ items });
}

export async function getForecastRunCourses(req, res) {
  const { runId } = forecastRunParamsSchema.parse(req.params);
  const items = await listForecastCourses(runId);
  if (!items.length) {
    throw new AppError(404, "FORECAST_RUN_NOT_FOUND", "No forecast run exists with that id.");
  }
  res.json({ forecast_run_id: runId, items });
}

export async function getForecastRunCourseDetail(req, res) {
  const { runId, courseId } = forecastCourseParamsSchema.parse(req.params);
  const item = await getForecastCourseDetail(runId, courseId);
  if (!item) {
    throw new AppError(404, "FORECAST_COURSE_NOT_FOUND", "That course does not belong to the requested forecast run.");
  }
  res.json(item);
}
