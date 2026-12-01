import test from "node:test";
import assert from "node:assert/strict";

// Importing the route schema also loads the DB module. The pool is not connected
// during these tests; this placeholder URL is never used to issue a query.
process.env.DATABASE_URL ??= "postgres://forecast_test:forecast_test@127.0.0.1:1/forecast_test";
const {
  createForecastRunSchema,
  forecastRunsQuerySchema,
  forecastRunParamsSchema,
  forecastCourseParamsSchema,
} = await import("../src/controllers/forecastRun.controller.js");

const runId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

test("forecast run body accepts exactly the two documented term ids", () => {
  assert.equal(createForecastRunSchema.safeParse({ targetTermId: 12, informationCutoffTermId: 9 }).success, true);
  assert.equal(createForecastRunSchema.safeParse({ targetTermId: 12, informationCutoffTermId: 9, userId: 4 }).success, false);
  assert.equal(createForecastRunSchema.safeParse({ targetTermId: 0, informationCutoffTermId: 9 }).success, false);
});

test("forecast run list requires termId", () => {
  assert.equal(forecastRunsQuerySchema.safeParse({ termId: "12" }).success, true);
  assert.equal(forecastRunsQuerySchema.safeParse({}).success, false);
  assert.equal(forecastRunsQuerySchema.safeParse({ termId: 12, bylaw: "old_cs" }).success, false);
});

test("forecast run and course paths validate UUID and positive course id", () => {
  assert.equal(forecastRunParamsSchema.safeParse({ runId }).success, true);
  assert.equal(forecastRunParamsSchema.safeParse({ runId: "not-a-uuid" }).success, false);
  assert.equal(forecastCourseParamsSchema.safeParse({ runId, courseId: "3" }).success, true);
  assert.equal(forecastCourseParamsSchema.safeParse({ runId, courseId: "0" }).success, false);
});
