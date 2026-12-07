import { query } from "../config/db.js";
import { AppError } from "../utils/AppError.js";
import { transaction } from "../utils/transaction.js";
import { recordAudit } from "./audit.service.js";

// Bylaw rules by CSV (doctor meeting 2026-12-07, item 12). The rules the engine follows
// are the credit_limit rows (caps by term type, population and CGPA band). The template
// is the current rules; the coordinator edits it and imports it. The file is the whole
// rule set of each bylaw it names: rows are matched by (bylaw, priority), changed in
// place, added, and rows missing from the file are removed. A first call without `apply`
// only validates and shows the changes.

export const COLUMNS = [
  "bylaw",
  "priority",
  "term_type",
  "population",
  "min_cgpa",
  "max_cgpa",
  "min_cgpa_inclusive",
  "max_cgpa_inclusive",
  "max_credits",
  "min_credits",
  "source_reference",
];
const TERM_TYPES = ["fall_spring", "summer"];
const POPULATIONS = [
  "default",
  "past_first_year",
  "first_semester",
  "graduating",
  "credits_remaining_below_minimum",
];
const MAX_ROWS = 200;

function cell(value) {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // A leading = + - @ would run as a formula in a spreadsheet.
  if (/^[=+@]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// The current rules as the template: header row first, one row per rule.
export async function rulesTemplateCsv() {
  const { rows } = await query(
    `SELECT b.code AS bylaw, cl.priority, cl.term_type, cl.population, cl.min_cgpa,
            cl.max_cgpa, cl.min_cgpa_inclusive, cl.max_cgpa_inclusive, cl.max_credits,
            cl.min_credits, cl.source_reference
       FROM credit_limit cl JOIN bylaw b ON b.id = cl.bylaw_id
      ORDER BY b.code, cl.priority`,
  );
  const lines = [COLUMNS.join(",")];
  for (const row of rows) lines.push(COLUMNS.map((c) => cell(row[c])).join(","));
  return `${lines.join("\n")}\n`;
}

// RFC 4180 reading: quoted cells, doubled quotes, CRLF or LF. Excel under some regional settings
// (Arabic, many European) saves with semicolons: a header line with semicolons and no commas is read so.
export function parseCsv(text) {
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  const header = src.split(/\r?\n/, 1)[0];
  const separator = header.includes(";") && !header.includes(",") ? ";" : ",";
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      record.push(field);
      field = "";
      if (record.some((v) => v !== "")) records.push(record);
      record = [];
    } else field += ch;
  }
  record.push(field);
  if (record.some((v) => v !== "")) records.push(record);
  return records;
}

const fail = (errors) =>
  new AppError(400, "VALIDATION_FAILED", "The rules file has errors.", errors);

// Checks every cell. Returns { rules } or throws 400 with one entry per problem
// (path = "row N: column", row 1 is the header).
function validateRows(records, bylawByCode) {
  const errors = [];
  const add = (row, column, message, code) =>
    errors.push({ path: `row ${row}: ${column}`, message, code });
  const [header = [], ...body] = records;
  const unknown = header.filter((h) => !COLUMNS.includes(h));
  const missing = COLUMNS.filter((c) => !header.includes(c));
  if (unknown.length || missing.length) {
    throw fail([
      ...unknown.map((h) => ({
        path: "row 1",
        message: `Unknown column "${h}".`,
        code: "unknown_column",
      })),
      ...missing.map((c) => ({
        path: "row 1",
        message: `Missing column "${c}".`,
        code: "missing_column",
      })),
    ]);
  }
  if (body.length === 0)
    throw fail([{ path: "file", message: "The file has no rules.", code: "empty" }]);
  if (body.length > MAX_ROWS)
    throw fail([
      { path: "file", message: `At most ${MAX_ROWS} rules per file.`, code: "too_many" },
    ]);

  const seen = new Set();
  const rules = body.map((cells, index) => {
    const row = index + 2;
    const raw = Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? "").trim()]));
    if (cells.length > header.length) add(row, "row", "Too many cells.", "too_many_cells");
    const rule = { row };
    const bylaw = bylawByCode.get(raw.bylaw);
    if (!bylaw) add(row, "bylaw", `Unknown bylaw "${raw.bylaw}".`, "not_found");
    rule.bylaw_id = bylaw;
    rule.bylaw = raw.bylaw;
    rule.priority = /^\d+$/.test(raw.priority) ? Number(raw.priority) : null;
    if (!rule.priority || rule.priority > 1000)
      add(row, "priority", "Priority is a whole number from 1.", "invalid");
    else if (seen.has(`${raw.bylaw}:${rule.priority}`))
      add(row, "priority", "Priority is used twice in this bylaw.", "taken");
    else seen.add(`${raw.bylaw}:${rule.priority}`);
    for (const [column, allowed] of [
      ["term_type", TERM_TYPES],
      ["population", POPULATIONS],
    ]) {
      if (!allowed.includes(raw[column]))
        add(row, column, `Use one of: ${allowed.join(", ")}.`, "invalid");
      rule[column] = raw[column];
    }
    for (const column of ["min_cgpa", "max_cgpa"]) {
      const text = raw[column];
      const value = text === "" ? null : Number(text);
      if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 4))
        add(row, column, "CGPA is a number from 0 to 4.", "invalid");
      rule[column] = value;
    }
    if (rule.min_cgpa !== null && rule.max_cgpa !== null && rule.min_cgpa >= rule.max_cgpa)
      add(row, "max_cgpa", "The upper CGPA must be above the lower CGPA.", "must_exceed_min_cgpa");
    for (const column of ["min_cgpa_inclusive", "max_cgpa_inclusive"]) {
      const text = raw[column].toLowerCase();
      if (!["", "true", "false"].includes(text))
        add(row, column, "Use true or false.", "invalid");
      rule[column] = text === "true";
    }
    for (const column of ["max_credits", "min_credits"]) {
      const text = raw[column];
      if (text !== "" && !/^\d{1,3}$/.test(text))
        add(row, column, "Credits are a whole number, or empty when not stated.", "invalid");
      rule[column] = text === "" ? null : Number(text);
    }
    if (rule.max_credits !== null && rule.min_credits !== null && rule.min_credits > rule.max_credits)
      add(row, "min_credits", "The minimum cannot exceed the maximum.", "invalid");
    if (!raw.source_reference)
      add(row, "source_reference", "Say where the rule comes from (bylaw article).", "required");
    rule.source_reference = raw.source_reference;
    return rule;
  });
  if (errors.length) throw fail(errors);
  return rules;
}

const FIELDS = COLUMNS.filter((c) => c !== "bylaw" && c !== "priority");
// numeric(4,2) comes back as "3.30": compare numbers as numbers.
const same = (a, b) => {
  if (a == null || b == null) return a == null && b == null;
  if (typeof a === "boolean" || typeof b === "boolean") return a === b;
  return Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a) === Number(b) : String(a) === String(b);
};

// Validates the CSV and compares it with the stored rules. With apply, writes the changes
// in one transaction and records one audit event per bylaw. Returns the changes either way.
export async function importRules(req, csv, apply) {
  const { rows: bylaws } = await query("SELECT id::int AS id, code FROM bylaw");
  const rules = validateRows(parseCsv(csv), new Map(bylaws.map((b) => [b.code, b.id])));

  const plan = { created: [], updated: [], deleted: [], unchanged: 0 };
  const run = async (db) => {
    for (const bylawId of new Set(rules.map((r) => r.bylaw_id))) {
      const code = bylaws.find((b) => b.id === bylawId).code;
      const { rows: stored } = await db.query(
        "SELECT * FROM credit_limit WHERE bylaw_id = $1 ORDER BY priority",
        [bylawId],
      );
      const byPriority = new Map(stored.map((s) => [s.priority, s]));
      const mine = rules.filter((r) => r.bylaw_id === bylawId);
      const counts = { created: 0, updated: 0, deleted: 0 };
      for (const rule of mine) {
        const old = byPriority.get(rule.priority);
        if (!old) {
          plan.created.push({ bylaw: code, priority: rule.priority });
          counts.created += 1;
          if (apply)
            await db.query(
              `INSERT INTO credit_limit (bylaw_id, priority, ${FIELDS.join(", ")})
               VALUES ($1, $2, ${FIELDS.map((_, i) => `$${i + 3}`).join(", ")})`,
              [bylawId, rule.priority, ...FIELDS.map((f) => rule[f])],
            );
          continue;
        }
        const changed = FIELDS.filter((f) => !same(old[f], rule[f]));
        if (!changed.length) {
          plan.unchanged += 1;
          continue;
        }
        plan.updated.push({ bylaw: code, priority: rule.priority, fields: changed });
        counts.updated += 1;
        if (apply)
          await db.query(
            `UPDATE credit_limit SET ${changed.map((f, i) => `${f} = $${i + 2}`).join(", ")},
                    updated_at = now() WHERE id = $1`,
            [old.id, ...changed.map((f) => rule[f])],
          );
      }
      const kept = new Set(mine.map((r) => r.priority));
      for (const old of stored.filter((s) => !kept.has(s.priority))) {
        plan.deleted.push({ bylaw: code, priority: old.priority });
        counts.deleted += 1;
        if (apply) {
          try {
            await db.query("DELETE FROM credit_limit WHERE id = $1", [old.id]);
          } catch (err) {
            if (err.constraint === "forecast_line_matched_credit_limit_id_fkey")
              throw new AppError(
                409,
                "CREDIT_LIMIT_IN_USE",
                `A stored forecast used ${code} rule ${old.priority}, so the file cannot remove it. Keep that row in the file.`,
              );
            throw err;
          }
        }
      }
      if (apply && counts.created + counts.updated + counts.deleted > 0)
        await recordAudit(
          db,
          req,
          "credit_limit.imported",
          { type: "bylaw", id: bylawId, label: code },
          `Imported credit limits for ${code} from CSV: ${counts.created} added, ${counts.updated} changed, ${counts.deleted} removed.`,
          { details: counts },
        );
    }
  };
  if (apply) await transaction(run);
  else await run({ query });
  return { applied: apply, rows: rules.length, ...plan };
}
