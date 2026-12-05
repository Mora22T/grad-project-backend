-- Up Migration

-- What npm run db:import recorded (Omar, 2026-12-05): one batch per loader run, one issue
-- per skipped or flagged row, and one snapshot per distinct registration file. The
-- admin Imports and University data pages read these. Nothing here changes the loaders'
-- results; it only keeps their report.
CREATE TABLE import_batch (
  id bigint GENERATED ALWAYS AS IDENTITY,
  batch_code varchar(40) NOT NULL,
  kind varchar(32) NOT NULL,
  source varchar(16) NOT NULL DEFAULT 'cli',
  file_name text NOT NULL,
  file_size_bytes bigint,
  sha256 char(64),
  status varchar(16) NOT NULL DEFAULT 'validating',
  rows_total integer NOT NULL DEFAULT 0,
  rows_accepted integer NOT NULL DEFAULT 0,
  rows_flagged integer NOT NULL DEFAULT 0,
  rows_rejected integer NOT NULL DEFAULT 0,
  rows_inserted integer NOT NULL DEFAULT 0,
  duration_ms integer,
  notes text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT import_batch_pkey PRIMARY KEY (id),
  CONSTRAINT import_batch_code_key UNIQUE (batch_code),
  CONSTRAINT import_batch_kind_check CHECK (kind IN ('student_roster', 'registration_export')),
  CONSTRAINT import_batch_status_check CHECK (status IN ('validating', 'completed', 'failed'))
);

CREATE TABLE import_issue (
  id bigint GENERATED ALWAYS AS IDENTITY,
  import_batch_id bigint NOT NULL,
  row_number integer,
  severity varchar(16) NOT NULL,
  outcome varchar(16) NOT NULL,
  code varchar(48) NOT NULL,
  check_code varchar(48) NOT NULL,
  entity varchar(32) NOT NULL,
  field varchar(48),
  record_key text,
  message text NOT NULL,
  raw_value text,
  review_status varchar(16) NOT NULL DEFAULT 'open',
  reviewed_by_user_id bigint,
  reviewed_at timestamptz,
  CONSTRAINT import_issue_pkey PRIMARY KEY (id),
  CONSTRAINT import_issue_batch_fkey FOREIGN KEY (import_batch_id)
    REFERENCES import_batch(id) ON DELETE CASCADE,
  CONSTRAINT import_issue_reviewer_fkey FOREIGN KEY (reviewed_by_user_id)
    REFERENCES app_user(id) ON DELETE SET NULL,
  CONSTRAINT import_issue_severity_check CHECK (severity IN ('error', 'warning', 'info')),
  CONSTRAINT import_issue_outcome_check CHECK (outcome IN ('rejected', 'flagged', 'inserted')),
  CONSTRAINT import_issue_review_check CHECK (review_status IN ('open', 'acknowledged'))
);
CREATE INDEX import_issue_batch_idx ON import_issue (import_batch_id);

-- One version of the registration data. snapshot_hash is the sha256 of the file; the same
-- file is not recorded twice. Only one snapshot per kind is current.
CREATE TABLE data_snapshot (
  id bigint GENERATED ALWAYS AS IDENTITY,
  kind varchar(24) NOT NULL DEFAULT 'registration',
  version_label varchar(64) NOT NULL,
  source varchar(16) NOT NULL DEFAULT 'cli',
  file_name text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  import_batch_id bigint,
  accepted_count integer NOT NULL DEFAULT 0,
  flagged_count integer NOT NULL DEFAULT 0,
  snapshot_hash char(64) NOT NULL,
  is_current boolean NOT NULL DEFAULT false,
  CONSTRAINT data_snapshot_pkey PRIMARY KEY (id),
  CONSTRAINT data_snapshot_kind_check CHECK (kind IN ('registration', 'faculty_roster')),
  CONSTRAINT data_snapshot_hash_key UNIQUE (kind, snapshot_hash),
  CONSTRAINT data_snapshot_label_key UNIQUE (kind, version_label),
  CONSTRAINT data_snapshot_batch_fkey FOREIGN KEY (import_batch_id)
    REFERENCES import_batch(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX data_snapshot_one_current ON data_snapshot (kind) WHERE is_current;

-- Down Migration

DROP TABLE data_snapshot;
DROP TABLE import_issue;
DROP TABLE import_batch;
