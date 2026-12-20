import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runReferenceAudit } from "./reference-data-audit.js";

let pool;

// Seeds write the reference tables again. Edits made on the admin pages (or by a CSV import) to
// these tables are recorded in the audit log: tell the person running the seed which of them it
// will reset. Credit limits are the exception: the seed leaves them alone once an edit is recorded.
const RESET_BY_SEED = ["bylaw", "program", "track", "grade_scale", "course", "requisite", "study_plan"];
async function warnAboutEditedRules(db) {
  let rows;
  try {
    ({ rows } = await db.query(
      `SELECT split_part(action, '.', 1) AS area, count(*)::int AS edits
         FROM audit_event
        WHERE split_part(action, '.', 1) = ANY($1) OR action LIKE 'credit\\_limit.%'
        GROUP BY 1 ORDER BY 1`,
      [RESET_BY_SEED],
    ));
  } catch {
    return; // no audit log yet: a fresh database has nothing to lose
  }
  const lost = rows.filter((r) => r.area !== "credit_limit");
  if (lost.length) {
    console.warn(
      `WARNING: the audit log records edits made in the app to ${lost
        .map((r) => `${r.area} (${r.edits})`)
        .join(", ")}. db:seed writes these tables again and will reset those edits. ` +
        "Back up the database first, or stop now (Ctrl+C) if you want to keep them.",
    );
  }
  if (rows.some((r) => r.area === "credit_limit")) {
    console.warn("Note: credit limits were edited in the app, so this seed leaves them as they are.");
  }
}

try {
  // Dynamic import so a missing DATABASE_URL (thrown at import time) is caught below.
  ({ pool } = await import("../src/config/db.js"));

  const seedsDir = fileURLToPath(new URL("../seeds/", import.meta.url));
  const entries = await readdir(seedsDir);
  const files = entries.filter((file) => file.endsWith(".sql")).sort();

  if (files.length === 0) {
    throw new Error("No seed files found in seeds/");
  } else {
    await warnAboutEditedRules(pool);
    let failed = false;

    for (const file of files) {
      const filePath = path.join(seedsDir, file);
      const sql = await readFile(filePath, "utf8");
      const client = await pool.connect();

      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("COMMIT");
        console.log(`Seeded: ${file}`);
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // The connection is already broken; the seed error below is the one to report.
        }
        console.error(
          `Seed failed in ${file}: ${err.message || err.code || String(err)}`,
        );
        process.exitCode = 1;
        failed = true;
        break;
      } finally {
        client.release();
      }
    }

    if (!failed) {
      await runReferenceAudit(pool);
      console.log("Seeding complete.");
    }
  }
} catch (err) {
  console.error(`Seeding failed: ${err.message || err.code || String(err)}`);
  process.exitCode = 1;
} finally {
  if (pool) {
    await pool.end();
  }
}
