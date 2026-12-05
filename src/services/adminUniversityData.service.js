import { query } from "../config/db.js";
import { AppError } from "../utils/AppError.js";
import { orderBy } from "../utils/list.js";
import { transaction } from "../utils/transaction.js";
import { recordAudit } from "./audit.service.js";

// Admin "University data" and "Imports" pages. Registrations are the real enrollment rows.
// There are no tables for snapshots, the faculty roster or import batches, and no data for
// them, so those lists are empty and their counts are 0. Each registration gets a data
// check: unresolved_result (no final result yet), label_mismatch (the file's status label
// disagrees with the stored attempt state) or consistent. Prerequisite checks are not run
// here: that is the forecast engine's rule evaluation.

// What attempt state each file status label should produce.
const EXPECTED_STATE = {
  passed: "passed",
  failed: "failed",
  withdrawn: "withdrawn",
  incomplete: "unresolved",
  registered: "active",
};
const expectedStateSql = `CASE e.status ${Object.entries(EXPECTED_STATE)
  .map(([status, state]) => `WHEN '${status}' THEN '${state}'`)
  .join(" ")} END`;

// One registration row with its data check.
const REGISTRATION_ROWS = `
  SELECT e.id::int AS id, NULL::int AS snapshot_id, s.id::int AS student_id, s.university_id,
         s.cohort_year, s.bylaw_id::int AS bylaw_id, s.program_id::int AS program_id,
         p.code AS program_code, s.track_id::int AS track_id,
         e.course_id::int AS course_id, c.code AS course_code,
         e.academic_term_id::int AS academic_term_id,
         e.status AS file_status, e.attempt_state, e.percentage, e.letter,
         CASE WHEN e.attempt_state = 'unresolved' THEN 'unresolved_result'
              WHEN e.attempt_state <> ${expectedStateSql} THEN 'label_mismatch'
              ELSE 'consistent' END AS validation_flag
    FROM enrollment e
    JOIN student s ON s.id = e.student_id
    JOIN course c ON c.id = e.course_id
    LEFT JOIN program p ON p.id = s.program_id`;

// A student's passed credits (each course once), added only to the rows that are shown.
const CREDITS_PASSED = `
  (SELECT COALESCE(sum(c2.credits), 0)::int FROM course c2
    WHERE c2.id IN (SELECT e2.course_id FROM enrollment e2
                     WHERE e2.student_id = r.student_id AND e2.attempt_state = 'passed'))`;

// Adds the severity and flag fields to a registration row.
function withFlag(row) {
  const severity = {
    label_mismatch: "error",
    unresolved_result: "warning",
  }[row.validation_flag];
  return {
    ...row,
    flag_severity: severity ?? null,
    flagged: Boolean(severity),
    flag_detail:
      row.validation_flag === "label_mismatch"
        ? `The file says ${row.file_status}, the stored attempt is ${row.attempt_state}.`
        : row.validation_flag === "unresolved_result"
          ? "No final result is recorded for this attempt yet."
          : null,
  };
}

// Columns the registration list can be sorted by.
export const REGISTRATION_SORT_COLUMNS = {
  university_id: "university_id",
  course_code: "course_code",
  cohort_year: "cohort_year",
  academic_term_id: "academic_term_id",
  validation_flag: "validation_flag",
  credits_passed: "credits_passed",
};

// One snapshot as the Version audit log shows it. imported_by is null: the CLI has no user.
const SNAPSHOT_ROWS = `
  SELECT s.id::int AS id, s.kind, s.version_label, s.source, s.file_name, s.imported_at,
         NULL::text AS imported_by, s.accepted_count, s.flagged_count,
         s.snapshot_hash, s.is_current
    FROM data_snapshot s`;

export const SNAPSHOT_SORT_COLUMNS = {
  imported_at: "imported_at",
  version_label: "version_label",
  accepted_count: "accepted_count",
  flagged_count: "flagged_count",
};

// GET /api/admin/university-data/snapshots
export async function listSnapshots(f) {
  const params = [f.q || null, f.kind ?? null, f.is_current ?? null];
  const where = `
    WHERE ($1::text IS NULL OR position(lower($1) IN lower(version_label)) > 0
           OR position(lower($1) IN lower(file_name)) > 0)
      AND ($2::text IS NULL OR kind = $2)
      AND ($3::boolean IS NULL OR is_current = $3)`;
  const [count, rows] = await Promise.all([
    query(`SELECT count(*)::int AS total FROM (${SNAPSHOT_ROWS}) r ${where}`, params),
    query(
      `SELECT * FROM (${SNAPSHOT_ROWS}) r ${where}
        ORDER BY ${orderBy(f.sort, SNAPSHOT_SORT_COLUMNS, "id DESC")}
        LIMIT $4 OFFSET $5`,
      [...params, f.page_size, (f.page - 1) * f.page_size],
    ),
  ]);
  return { items: rows.rows, total: count.rows[0].total, page: f.page, page_size: f.page_size };
}

// The cards at the top of the University data page.
export async function universityDataSummary() {
  const [term, regs, snapshot] = await Promise.all([
    query(
      `SELECT id::int AS id, academic_year, term_type, status
         FROM academic_term_calendar WHERE status = 'active' LIMIT 1`,
    ),
    query(
      `SELECT count(*)::int AS records,
              count(*) FILTER (WHERE validation_flag = 'consistent')::int AS accepted,
              count(*) FILTER (WHERE validation_flag <> 'consistent')::int AS flagged,
              count(DISTINCT student_id)::int AS students
         FROM (SELECT e.student_id,
                      CASE WHEN e.attempt_state = 'unresolved' THEN 'unresolved_result'
                           WHEN e.attempt_state <> ${expectedStateSql} THEN 'label_mismatch'
                           ELSE 'consistent' END AS validation_flag
                 FROM enrollment e) x`,
    ),
    query(`${SNAPSHOT_ROWS} WHERE s.is_current AND s.kind = 'registration' LIMIT 1`),
  ]);
  return {
    active_term: term.rows[0] ?? null,
    faculty: { total: 0, active: 0, accepted: 0, flagged: 0 },
    registrations: regs.rows[0],
    // Nothing locks the data: no snapshot process exists yet.
    data_lock: {
      state: "unlocked",
      locked: false,
      locked_at: null,
      locked_by: null,
      scope: null,
    },
    faculty_snapshot: null,
    registration_snapshot: snapshot.rows[0] ?? null,
  };
}

// One page of registrations. q matches the university ID or the course code.
export async function listRegistrations(f) {
  const params = [
    f.q || null,
    f.bylaw_id ?? null,
    f.program_id ?? null,
    f.cohort_year ?? null,
    f.course_id ?? null,
    f.academic_term_id ?? null,
    f.validation_flag ?? null,
    f.flagged ?? null,
  ];
  const where = `
    WHERE ($1::text IS NULL OR university_id ILIKE '%' || $1 || '%' OR course_code ILIKE '%' || $1 || '%')
      AND ($2::int IS NULL OR bylaw_id = $2)
      AND ($3::int IS NULL OR program_id = $3)
      AND ($4::int IS NULL OR cohort_year = $4)
      AND ($5::int IS NULL OR course_id = $5)
      AND ($6::int IS NULL OR academic_term_id = $6)
      AND ($7::text IS NULL OR validation_flag = $7)
      AND ($8::boolean IS NULL OR (validation_flag <> 'consistent') = $8)`;
  const [count, rows] = await Promise.all([
    query(
      `SELECT count(*)::int AS total FROM (${REGISTRATION_ROWS}) r ${where}`,
      params,
    ),
    query(
      `SELECT * FROM (
         SELECT r.*, ${CREDITS_PASSED} AS credits_passed FROM (${REGISTRATION_ROWS}) r ${where}
       ) r
        ORDER BY ${orderBy(f.sort, REGISTRATION_SORT_COLUMNS, "id")}
        LIMIT $9 OFFSET $10`,
      [...params, f.page_size, (f.page - 1) * f.page_size],
    ),
  ]);
  return {
    items: rows.rows.map(withFlag),
    total: count.rows[0].total,
    page: f.page,
    page_size: f.page_size,
  };
}

// One registration with every attempt of that student at that course. Null if unknown.
export async function getRegistration(id) {
  const {
    rows: [row],
  } = await query(
    `SELECT r.*, ${CREDITS_PASSED} AS credits_passed FROM (${REGISTRATION_ROWS}) r WHERE id = $1`,
    [id],
  );
  if (!row) return null;
  const { rows: attempts } = await query(
    `SELECT e.id::int AS id, e.academic_term_id::int AS academic_term_id, t.academic_year,
            t.term_type, e.status AS file_status, e.attempt_state, e.letter, e.percentage
       FROM enrollment e JOIN academic_term t ON t.id = e.academic_term_id
      WHERE e.student_id = $1 AND e.course_id = $2
      ORDER BY t.academic_year,
               CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 ELSE 3 END`,
    [row.student_id, row.course_id],
  );
  return { ...withFlag(row), attempts };
}

// The checks each kind of import runs (the loaders' own rules), for the batch detail.
const CHECKS = {
  registration_export: ["student_exists", "course_in_bylaw", "one_grade_per_term"],
  student_roster: [],
};
const CHECK_COUNT = new Set(Object.values(CHECKS).flat()).size;

const BATCH_ROWS = `
  SELECT b.id::int AS id, b.batch_code, b.kind, b.source, b.file_name,
         b.file_size_bytes::int AS file_size_bytes, b.sha256, NULL::int AS bylaw_id,
         NULL::int AS academic_term_id, b.status, b.rows_total, b.rows_accepted,
         b.rows_flagged, b.rows_rejected, b.rows_inserted, b.duration_ms,
         NULL::int AS uploaded_by_user_id, NULL::text AS uploaded_by_name, b.notes,
         b.started_at, b.finished_at, b.created_at,
         jsonb_build_object(
           'error', (SELECT count(*)::int FROM import_issue i WHERE i.import_batch_id = b.id AND i.severity = 'error'),
           'warning', (SELECT count(*)::int FROM import_issue i WHERE i.import_batch_id = b.id AND i.severity = 'warning'),
           'info', (SELECT count(*)::int FROM import_issue i WHERE i.import_batch_id = b.id AND i.severity = 'info')) AS issue_counts,
         (SELECT count(*)::int FROM import_issue i WHERE i.import_batch_id = b.id AND i.review_status = 'open') AS open_review_count
    FROM import_batch b`;

export const BATCH_SORT_COLUMNS = {
  created_at: "created_at",
  started_at: "started_at",
  file_name: "file_name",
  kind: "kind",
  status: "status",
  rows_total: "rows_total",
};

// GET /api/admin/imports/summary
export async function importsSummary() {
  const {
    rows: [t],
  } = await query(
    `SELECT count(*)::int AS total_batches,
            count(*) FILTER (WHERE status = 'completed')::int AS completed,
            count(*) FILTER (WHERE status = 'failed')::int AS failed,
            count(*) FILTER (WHERE status = 'validating')::int AS validating,
            max(finished_at) AS last_import_at,
            COALESCE(sum(rows_total), 0)::int AS rows_total,
            COALESCE(sum(rows_accepted), 0)::int AS rows_accepted,
            COALESCE(sum(rows_flagged), 0)::int AS rows_flagged,
            COALESCE(sum(rows_rejected), 0)::int AS rows_rejected
       FROM import_batch`,
  );
  const [open, latest, kinds] = await Promise.all([
    query("SELECT count(*)::int AS n FROM import_issue WHERE review_status = 'open'"),
    query(`SELECT * FROM (${BATCH_ROWS}) r ORDER BY created_at DESC, id DESC LIMIT 1`),
    query(
      `SELECT DISTINCT ON (kind) kind, source, id::int AS last_batch_id, status AS last_status,
              finished_at AS last_import_at
         FROM import_batch ORDER BY kind, created_at DESC, id DESC`,
    ),
  ]);
  return {
    ...t,
    latest_batch: latest.rows[0] ?? null,
    open_review_count: open.rows[0].n,
    checks_active: t.total_batches ? CHECK_COUNT : 0,
    kinds: kinds.rows,
  };
}

// GET /api/admin/imports
export async function listImports(f) {
  const params = [f.q || null, f.kind ?? null, f.source ?? null, f.status ?? null];
  const where = `
    WHERE ($1::text IS NULL OR position(lower($1) IN lower(file_name)) > 0
           OR position(lower($1) IN lower(batch_code)) > 0)
      AND ($2::text IS NULL OR kind = $2)
      AND ($3::text IS NULL OR source = $3)
      AND ($4::text IS NULL OR status = $4)`;
  const [count, rows] = await Promise.all([
    query(`SELECT count(*)::int AS total FROM (${BATCH_ROWS}) r ${where}`, params),
    query(
      `SELECT * FROM (${BATCH_ROWS}) r ${where}
        ORDER BY ${orderBy(f.sort, BATCH_SORT_COLUMNS, "id DESC")}
        LIMIT $5 OFFSET $6`,
      [...params, f.page_size, (f.page - 1) * f.page_size],
    ),
  ]);
  return { items: rows.rows, total: count.rows[0].total, page: f.page, page_size: f.page_size };
}

// GET /api/admin/imports/:id: the batch with its checks. Null if unknown.
export async function getImport(id) {
  const {
    rows: [batch],
  } = await query(`SELECT * FROM (${BATCH_ROWS}) r WHERE id = $1`, [id]);
  if (!batch) return null;
  const { rows: byCheck } = await query(
    `SELECT check_code,
            count(*)::int AS issue_count,
            count(*) FILTER (WHERE severity = 'error')::int AS error,
            count(*) FILTER (WHERE severity = 'warning')::int AS warning,
            count(*) FILTER (WHERE severity = 'info')::int AS info
       FROM import_issue WHERE import_batch_id = $1 GROUP BY check_code`,
    [id],
  );
  const found = new Map(byCheck.map((c) => [c.check_code, c]));
  const failed = batch.status === "failed";
  const checks = (CHECKS[batch.kind] ?? []).map((code) => {
    const c = found.get(code);
    return {
      code,
      status: failed ? "failed" : c ? "flagged" : "passed",
      issue_count: c?.issue_count ?? 0,
      error: c?.error ?? 0,
      warning: c?.warning ?? 0,
      info: c?.info ?? 0,
    };
  });
  return {
    ...batch,
    academic_term: null,
    pass_rate: batch.rows_total ? Math.round((batch.rows_accepted / batch.rows_total) * 1000) / 10 : null,
    checks,
  };
}

const ISSUE_ROWS = `
  SELECT i.id::int AS id, i.import_batch_id::int AS import_batch_id, i.row_number,
         i.severity, i.outcome, i.code, i.check_code, i.entity, i.field, i.record_key,
         i.message, i.raw_value, NULL::int AS data_gap_id, i.review_status
    FROM import_issue i`;

export const ISSUE_SORT_COLUMNS = {
  id: "id",
  severity: "severity",
  code: "code",
  record_key: "record_key",
};

// GET /api/admin/imports/:id/issues. Null when the batch does not exist.
export async function listImportIssues(batchId, f) {
  const exists = await query("SELECT 1 FROM import_batch WHERE id = $1", [batchId]);
  if (!exists.rowCount) return null;
  const params = [
    batchId,
    f.severity ?? null,
    f.outcome ?? null,
    f.review_status ?? null,
    f.code ?? null,
    f.check_code ?? null,
    f.q || null,
  ];
  const where = `
    WHERE import_batch_id = $1
      AND ($2::text IS NULL OR severity = $2)
      AND ($3::text IS NULL OR outcome = $3)
      AND ($4::text IS NULL OR review_status = $4)
      AND ($5::text IS NULL OR code = $5)
      AND ($6::text IS NULL OR check_code = $6)
      AND ($7::text IS NULL OR position(lower($7) IN lower(coalesce(record_key, ''))) > 0
           OR position(lower($7) IN lower(message)) > 0
           OR position(lower($7) IN lower(coalesce(raw_value, ''))) > 0)`;
  const [count, rows] = await Promise.all([
    query(`SELECT count(*)::int AS total FROM (${ISSUE_ROWS}) r ${where}`, params),
    query(
      `SELECT * FROM (${ISSUE_ROWS}) r ${where}
        ORDER BY ${orderBy(f.sort, ISSUE_SORT_COLUMNS, "id")}
        LIMIT $8 OFFSET $9`,
      [...params, f.page_size, (f.page - 1) * f.page_size],
    ),
  ]);
  return { items: rows.rows, total: count.rows[0].total, page: f.page, page_size: f.page_size };
}

// PATCH /api/admin/imports/:id/issues/:issueId: an admin acknowledges (or reopens) a row.
// Audited with who and what changed.
export async function reviewImportIssue(req, batchId, issueId, reviewStatus) {
  return transaction(async (client) => {
    const {
      rows: [before],
    } = await client.query(
      "SELECT review_status, record_key, code FROM import_issue WHERE id = $1 AND import_batch_id = $2 FOR UPDATE",
      [issueId, batchId],
    );
    if (!before) throw new AppError(404, "NOT_FOUND", "No such issue in this batch.");
    if (before.review_status !== reviewStatus) {
      await client.query(
        `UPDATE import_issue SET review_status = $2,
                reviewed_by_user_id = $3, reviewed_at = now() WHERE id = $1`,
        [issueId, reviewStatus, req.user.id],
      );
      await recordAudit(
        client,
        req,
        "import_issue.reviewed",
        { type: "import_issue", id: issueId, label: `${before.code} ${before.record_key ?? ""}`.trim() },
        `Import issue ${issueId}: ${before.review_status} to ${reviewStatus}.`,
        { details: { review_status: { from: before.review_status, to: reviewStatus }, import_batch_id: batchId } },
      );
    }
    const {
      rows: [row],
    } = await client.query(`SELECT * FROM (${ISSUE_ROWS}) r WHERE id = $1`, [issueId]);
    return row;
  });
}
