import { z } from "zod";
import {
  BATCH_SORT_COLUMNS,
  getImport,
  getRegistration,
  importsSummary,
  ISSUE_SORT_COLUMNS,
  listImportIssues,
  listImports,
  listRegistrations,
  listSnapshots,
  REGISTRATION_SORT_COLUMNS,
  reviewImportIssue,
  SNAPSHOT_SORT_COLUMNS,
  universityDataSummary,
} from "../services/adminUniversityData.service.js";
import { AppError } from "../utils/AppError.js";
import { listFields, optionalFilter } from "../utils/list.js";

const id = z.coerce.number().int().positive();
const optionalId = z.preprocess(
  (v) => (v === "all" || v === "" ? undefined : v),
  id.optional(),
);

// GET /api/admin/university-data/registrations.
export const registrationsQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  bylaw_id: optionalId,
  program_id: optionalId,
  cohort_year: optionalId,
  course_id: optionalId,
  academic_term_id: optionalId,
  validation_flag: optionalFilter(),
  flagged: z
    .enum(["true", "false", "all", ""])
    .optional()
    .transform((v) =>
      v === "true" ? true : v === "false" ? false : undefined,
    ),
  ...listFields(REGISTRATION_SORT_COLUMNS, "university_id"),
});

// GET /api/admin/university-data/snapshots.
export const snapshotsQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  kind: optionalFilter(24),
  is_current: z
    .enum(["true", "false", "all", ""])
    .optional()
    .transform((v) => (v === "true" ? true : v === "false" ? false : undefined)),
  ...listFields(SNAPSHOT_SORT_COLUMNS, "-imported_at"),
});

// GET /api/admin/imports.
export const importsQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  kind: optionalFilter(32),
  source: optionalFilter(16),
  status: optionalFilter(16),
  bylaw_id: z.string().max(12).optional(),
  ...listFields(BATCH_SORT_COLUMNS, "-created_at"),
});

// GET /api/admin/imports/:id/issues.
export const importIssuesQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  severity: optionalFilter(16),
  outcome: optionalFilter(16),
  review_status: optionalFilter(16),
  code: optionalFilter(48),
  check_code: optionalFilter(48),
  ...listFields(ISSUE_SORT_COLUMNS, "id", 20),
});

// PATCH /api/admin/imports/:id/issues/:issueId.
export const reviewIssueSchema = z.strictObject({
  review_status: z.enum(["open", "acknowledged"]),
});

// Any list query with no matching table: accepted, always answered with an empty page.
export const anyListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    page_size: z.coerce.number().int().min(1).max(100).default(10),
  })
  .passthrough();

// An empty page in the usual list shape.
const emptyPage = (req) => ({
  items: [],
  total: 0,
  page: req.validatedQuery.page,
  page_size: req.validatedQuery.page_size,
});

// 501 for an action that needs an ingestion pipeline that does not exist yet.
const notAvailable = () =>
  new AppError(
    501,
    "NOT_AVAILABLE",
    "File ingestion is not available in the app yet. Imports run with npm run db:import.",
  );

// GET /api/admin/university-data/summary.
export async function getUniversityDataSummary(req, res) {
  res.json(await universityDataSummary());
}

// GET /api/admin/university-data/registrations.
export async function getRegistrations(req, res) {
  res.json(await listRegistrations(req.validatedQuery));
}

// GET /api/admin/university-data/registrations/:id.
export async function getRegistrationById(req, res) {
  const row = await getRegistration(id.parse(req.params.id));
  if (!row)
    throw new AppError(404, "NOT_FOUND", "No registration with this id.");
  res.json(row);
}

// GET .../snapshots.
export async function getSnapshots(req, res) {
  res.json(await listSnapshots(req.validatedQuery));
}

// GET .../faculty: no faculty file exists, so the list is always empty.
export function getEmptyList(req, res) {
  res.json(emptyPage(req));
}

// GET .../faculty/:id: nothing to find.
export function getNothing() {
  throw new AppError(404, "NOT_FOUND", "No such record.");
}

// POST snapshots and POST imports: files are loaded with npm run db:import, not uploaded.
export function postNotAvailable() {
  throw notAvailable();
}

// GET /api/admin/imports/summary.
export async function getImportsSummary(req, res) {
  res.json(await importsSummary());
}

// GET /api/admin/imports.
export async function getImports(req, res) {
  res.json(await listImports(req.validatedQuery));
}

// GET /api/admin/imports/:id.
export async function getImportById(req, res) {
  const row = await getImport(id.parse(req.params.id));
  if (!row) throw new AppError(404, "NOT_FOUND", "No import with this id.");
  res.json(row);
}

// GET /api/admin/imports/:id/issues.
export async function getImportIssues(req, res) {
  const page = await listImportIssues(id.parse(req.params.id), req.validatedQuery);
  if (!page) throw new AppError(404, "NOT_FOUND", "No import with this id.");
  res.json(page);
}

// PATCH /api/admin/imports/:id/issues/:issueId.
export async function patchImportIssue(req, res) {
  res.json(
    await reviewImportIssue(
      req,
      id.parse(req.params.id),
      id.parse(req.params.issueId),
      req.body.review_status,
    ),
  );
}
