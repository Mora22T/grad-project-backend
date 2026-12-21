-- Up Migration

-- Section sizing level of a prediction row (2026-12-21, Omar: P70 by default, the coordinator may choose).
--   headcount_p70  70th percentile of the simulated seats (widened like headcount_p80).
--   sizing_level   the level the row's implied sections were sized on: mean (= predicted_headcount), p70 or p80.
-- Null on rows without a prediction; prediction rows stored before this column were sized on P80.
ALTER TABLE offering_forecast
  ADD COLUMN headcount_p70 numeric(10,2),
  ADD COLUMN sizing_level varchar(8),
  ADD CONSTRAINT offering_forecast_sizing_check CHECK (
    (headcount_p70 IS NULL OR headcount_p70 >= 0)
    AND (sizing_level IS NULL OR sizing_level IN ('mean', 'p70', 'p80'))
  );

-- Down Migration

ALTER TABLE offering_forecast
  DROP CONSTRAINT offering_forecast_sizing_check,
  DROP COLUMN sizing_level,
  DROP COLUMN headcount_p70;
