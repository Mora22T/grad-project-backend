import { query } from "../config/db.js";
import { AppError } from "../utils/AppError.js";
import { transaction } from "../utils/transaction.js";
import { changes, recordAudit } from "./audit.service.js";

// Admin read and edit of the class sizes the forecast turns headcount into sections with
// (table class_size). A default per component, and an override for one course. Every change
// is audited. Clearing is_provisional is how the team records that the doctor confirmed a size.

export const COMPONENTS = [
  "lecture",
  "tutorial",
  "computing_lab",
  "physics_circuits_lab",
];

// GET /api/admin/class-sizes: the defaults and the per-course overrides.
export async function listClassSizes() {
  const [defaults, overrides] = await Promise.all([
    query(
      `SELECT component, size, is_provisional, source_reference, updated_at
         FROM class_size WHERE course_id IS NULL ORDER BY id`,
    ),
    query(
      `SELECT cs.component, cs.course_id::int AS course_id, c.code AS course_code,
              c.title AS course_title, cs.size, cs.updated_at
         FROM class_size cs JOIN course c ON c.id = cs.course_id
        ORDER BY c.code, cs.component`,
    ),
  ]);
  return { defaults: defaults.rows, overrides: overrides.rows };
}

// PUT /api/admin/class-sizes/defaults/:component: changes a default. Without is_provisional the
// flag stays as it is; false records a confirmed size.
export async function updateDefault(req, component, { size, is_provisional }) {
  return transaction(async (client) => {
    const {
      rows: [before],
    } = await client.query(
      `SELECT size, is_provisional FROM class_size
        WHERE component = $1 AND course_id IS NULL FOR UPDATE`,
      [component],
    );
    if (!before) throw new AppError(404, "NOT_FOUND", "No default for this component.");
    const next = { size, is_provisional: is_provisional ?? before.is_provisional };
    const diff = changes(before, next, ["size", "is_provisional"]);
    if (Object.keys(diff).length) {
      await client.query(
        `UPDATE class_size SET size = $2, is_provisional = $3, updated_at = now()
          WHERE component = $1 AND course_id IS NULL`,
        [component, next.size, next.is_provisional],
      );
      await recordAudit(
        client,
        req,
        "class_size.updated",
        { type: "class_size", id: null, label: component },
        `Default class size for ${component}: ${Object.keys(diff).join(", ")}.`,
        { details: diff },
      );
    }
    return { component, ...next, unchanged: Object.keys(diff).length === 0 };
  });
}

// PUT /api/admin/class-sizes/courses/:courseId/:component: sets or changes a course override.
export async function setOverride(req, courseId, component, size) {
  return transaction(async (client) => {
    const {
      rows: [course],
    } = await client.query("SELECT code FROM course WHERE id = $1", [courseId]);
    if (!course) throw new AppError(404, "NOT_FOUND", "Course not found.");
    const {
      rows: [before],
    } = await client.query(
      "SELECT size FROM class_size WHERE component = $1 AND course_id = $2 FOR UPDATE",
      [component, courseId],
    );
    if (before?.size === size) return { course_id: courseId, component, size, unchanged: true };
    if (before) {
      await client.query(
        "UPDATE class_size SET size = $3, updated_at = now() WHERE component = $1 AND course_id = $2",
        [component, courseId, size],
      );
    } else {
      await client.query(
        `INSERT INTO class_size (component, course_id, size, is_provisional, source_reference)
         VALUES ($1, $2, $3, false, 'Set by an admin')`,
        [component, courseId, size],
      );
    }
    await recordAudit(
      client,
      req,
      "class_size.override_set",
      { type: "course", id: courseId, label: course.code },
      `Class size override for ${course.code} ${component}: ${before?.size ?? "none"} to ${size}.`,
      { details: { size: { from: before?.size ?? null, to: size }, component } },
    );
    return { course_id: courseId, component, size, unchanged: false };
  });
}

// DELETE /api/admin/class-sizes/courses/:courseId/:component: back to the default.
export async function removeOverride(req, courseId, component) {
  return transaction(async (client) => {
    const {
      rows: [row],
    } = await client.query(
      `DELETE FROM class_size WHERE component = $1 AND course_id = $2
       RETURNING size, (SELECT code FROM course WHERE id = $2) AS code`,
      [component, courseId],
    );
    if (!row) throw new AppError(404, "NOT_FOUND", "No override for this course and component.");
    await recordAudit(
      client,
      req,
      "class_size.override_removed",
      { type: "course", id: courseId, label: row.code },
      `Removed the class size override for ${row.code} ${component} (was ${row.size}).`,
      { details: { size: { from: row.size, to: null }, component } },
    );
    return { course_id: courseId, component, removed: true };
  });
}
