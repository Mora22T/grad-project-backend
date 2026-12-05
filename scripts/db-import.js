// npm run db:import: load the registration extract (students, then enrollments) into a local database,
// and record what happened (Imports and University data pages read it).
// Skips when `enrollment` already has rows; `npm run db:import -- --again` loads a newer extract over them
// (the loaders update only rows whose mapping changed). The CSV is never committed: set IMPORT_CSV in .env
// to its path (see the header of db/import/load_students.sql for how to export it from the workbook).
// Each run records one batch per loader (import_batch), the skipped or flagged rows (import_issue) and,
// when the registration file is new, one snapshot (data_snapshot, hash = sha256 of the file).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openSync, closeSync, existsSync, readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_STUDENTS = 1005; // ActiveStudentsAllProg_Anonymized.xlsx (Omar, 2026-10-18)

function runLoader(file, csv, extraArgs = []) {
  const script = fileURLToPath(
    new URL(`../db/import/${file}`, import.meta.url),
  );
  const fd = openSync(csv, "r");
  try {
    const res = spawnSync(
      "psql",
      [
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        ...extraArgs,
        process.env.DATABASE_URL,
        "-f",
        script,
      ],
      { stdio: [fd, "inherit", "inherit"] },
    );
    if (res.error)
      throw new Error(
        `could not start psql (is it on PATH?): ${res.error.message}`,
      );
    if (res.status !== 0)
      throw new Error(`${file} failed; nothing from it was written`);
  } finally {
    closeSync(fd);
  }
}

const stamp = () =>
  new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);

// Runs one loader inside a recorded batch. `after` returns the counts to store.
async function recordedRun(pool, { kind, suffix, csv, hash, loader, args, after }) {
  const started = Date.now();
  const {
    rows: [batch],
  } = await pool.query(
    `INSERT INTO import_batch (batch_code, kind, file_name, file_size_bytes, sha256)
     VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id`,
    [`IMP-${stamp()}-${suffix}`, kind, basename(csv), statSync(csv).size, hash],
  );
  try {
    const before = await pool.query("SELECT count(*)::int AS n FROM student");
    runLoader(loader, csv, ["-v", `batch_id=${batch.id}`, ...args]);
    const counts = await after(pool, before.rows[0].n);
    await pool.query(
      `UPDATE import_batch SET status = 'completed', finished_at = now(), duration_ms = $2,
              rows_total = COALESCE(NULLIF(rows_total, 0), $3),
              rows_accepted = COALESCE(NULLIF(rows_accepted, 0), $3),
              rows_inserted = COALESCE(NULLIF(rows_inserted, 0), $4)
        WHERE id = $1`,
      [batch.id, Date.now() - started, counts.total, counts.inserted],
    );
  } catch (err) {
    await pool.query(
      `UPDATE import_batch SET status = 'failed', finished_at = now(), duration_ms = $2, notes = $3 WHERE id = $1`,
      [batch.id, Date.now() - started, String(err.message).slice(0, 500)],
    );
    throw err;
  }
  return batch.id;
}

let pool;
try {
  ({ pool } = await import("../src/config/db.js"));
  const again = process.argv.includes("--again");

  const { rows } = await pool.query(
    "SELECT count(*)::int AS n FROM enrollment",
  );
  if (rows[0].n > 0 && !again) {
    console.log(
      `Import skipped: enrollment already has ${rows[0].n} rows (use --again to load a newer extract).`,
    );
  } else {
    const csv = process.env.IMPORT_CSV;
    if (!csv)
      throw new Error(
        "IMPORT_CSV is not set in .env (path to the extract CSV)",
      );
    if (!existsSync(csv)) throw new Error(`IMPORT_CSV file not found: ${csv}`);
    const hash = createHash("sha256").update(readFileSync(csv)).digest("hex");

    await recordedRun(pool, {
      kind: "student_roster",
      suffix: "stu",
      csv,
      hash,
      loader: "load_students.sql",
      args: ["-v", `expected_students=${EXPECTED_STUDENTS}`],
      after: async (p, before) => {
        const total = (await p.query("SELECT count(*)::int AS n FROM student")).rows[0].n;
        return { total, inserted: Math.max(0, total - before) };
      },
    });
    const batchId = await recordedRun(pool, {
      kind: "registration_export",
      suffix: "reg",
      csv,
      hash,
      loader: "load_enrollments.sql",
      args: [],
      after: async (p) => ({
        total: (await p.query("SELECT count(*)::int AS n FROM enrollment")).rows[0].n,
        inserted: 0,
      }),
    });

    // One snapshot per distinct file; loading the same file again only makes it current.
    const { rows: counts } = await pool.query(
      "SELECT rows_accepted, rows_flagged FROM import_batch WHERE id = $1",
      [batchId],
    );
    const existing = await pool.query(
      "SELECT id FROM data_snapshot WHERE kind = 'registration' AND snapshot_hash = $1",
      [hash],
    );
    await pool.query("BEGIN");
    await pool.query("UPDATE data_snapshot SET is_current = false WHERE kind = 'registration' AND is_current");
    if (existing.rows[0]) {
      await pool.query("UPDATE data_snapshot SET is_current = true WHERE id = $1", [existing.rows[0].id]);
    } else {
      const { rows: n } = await pool.query(
        "SELECT count(*)::int + 1 AS n FROM data_snapshot WHERE kind = 'registration'",
      );
      await pool.query(
        `INSERT INTO data_snapshot (version_label, file_name, import_batch_id, accepted_count, flagged_count, snapshot_hash, is_current)
         VALUES ($1, $2, $3, $4, $5, $6, true)`,
        [`registration-v${n[0].n}`, basename(csv), batchId, counts[0].rows_accepted, counts[0].rows_flagged, hash],
      );
    }
    await pool.query("COMMIT");
    console.log("Import complete.");
  }
} catch (err) {
  if (pool) await pool.query("ROLLBACK").catch(() => {});
  console.error(`Import failed: ${err.message || err.code || String(err)}`);
  process.exitCode = 1;
} finally {
  if (pool) await pool.end();
}
