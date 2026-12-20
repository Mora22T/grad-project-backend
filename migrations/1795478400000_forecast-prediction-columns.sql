-- Up Migration

-- Prediction columns of a course row (2026-12-20, core logic v5). Filled only by runs whose target is the next term
-- after the newest registrations; null on older runs and on further-ahead runs, which keep the rules-only result.
--   headcount_p80     80th percentile of the simulated seats; the lecture/tutorial/lab sections of the row use it.
--   headcount_low     10th percentile, widened by this method's own errors on the last two known terms.
--   headcount_high    90th percentile, widened the same way.
--   demand_by_source  mean seats by source (on_plan, behind, retake, elective_box, new_intake, ...).
ALTER TABLE offering_forecast
  ADD COLUMN headcount_p80 numeric(10,2),
  ADD COLUMN headcount_low numeric(10,2),
  ADD COLUMN headcount_high numeric(10,2),
  ADD COLUMN demand_by_source jsonb,
  ADD CONSTRAINT offering_forecast_prediction_check CHECK (
    (headcount_p80 IS NULL OR headcount_p80 >= 0)
    AND (headcount_low IS NULL OR headcount_low >= 0)
    AND (headcount_high IS NULL OR headcount_high >= 0)
    AND (headcount_low IS NULL OR headcount_high IS NULL OR headcount_low <= headcount_high)
  );

-- Down Migration

ALTER TABLE offering_forecast
  DROP CONSTRAINT offering_forecast_prediction_check,
  DROP COLUMN demand_by_source,
  DROP COLUMN headcount_high,
  DROP COLUMN headcount_low,
  DROP COLUMN headcount_p80;
