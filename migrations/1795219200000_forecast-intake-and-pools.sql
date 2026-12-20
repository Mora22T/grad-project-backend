-- Up Migration

-- Starters the coordinator expects after the newest starter in the registration data (2026-12-20).
-- Their demand is added to the course rows of the run as plain headcount (no student rows), so the
-- run keeps what it was told. count is a coordinator assumption, never data.
CREATE TABLE forecast_run_intake (
  forecast_run_id uuid NOT NULL,
  start_term_id bigint NOT NULL,
  student_count integer NOT NULL,
  bylaw_code varchar(16) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT forecast_run_intake_pkey PRIMARY KEY (forecast_run_id, start_term_id),
  CONSTRAINT forecast_run_intake_term_fkey FOREIGN KEY (start_term_id)
    REFERENCES academic_term(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT forecast_run_intake_bylaw_check CHECK (bylaw_code IN ('old_cs', 'bylaw_2025')),
  CONSTRAINT forecast_run_intake_count_check CHECK (student_count > 0 AND student_count <= 5000)
);

-- One line per elective / general-education pool box of a run: how many students sit on that box this
-- term. A pool box has no per-course demand (one box of 3 credits), so the total is the reliable number.
CREATE TABLE forecast_pool_line (
  forecast_run_id uuid NOT NULL,
  elective_pool_id bigint NOT NULL,
  predicted_headcount numeric(10,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT forecast_pool_line_pkey PRIMARY KEY (forecast_run_id, elective_pool_id),
  CONSTRAINT forecast_pool_line_pool_fkey FOREIGN KEY (elective_pool_id)
    REFERENCES elective_pool(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT forecast_pool_line_headcount_check CHECK (predicted_headcount >= 0)
);

-- Down Migration

DROP TABLE forecast_pool_line;
DROP TABLE forecast_run_intake;
