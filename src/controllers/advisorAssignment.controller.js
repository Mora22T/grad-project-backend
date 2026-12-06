import { z } from "zod";
import {
  STUDENT_SORT_COLUMNS,
  assignStudents,
  listAdvisors,
  listAssignmentStudents,
  unassignStudents,
} from "../services/advisorAssignment.service.js";
import { listFields, optionalFilter } from "../utils/list.js";

const id = z.coerce.number().int().positive();
const studentIds = z
  .array(z.number().int().positive())
  .min(1)
  .max(500)
  .transform((ids) => [...new Set(ids)]);

export const assignmentStudentsQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  advisor_id: id.optional(),
  unassigned: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
  assigned: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
  bylaw_code: optionalFilter(),
  ...listFields(STUDENT_SORT_COLUMNS, "university_id", 25),
});

export const assignSchema = z.strictObject({
  advisor_id: id,
  student_ids: studentIds,
});
export const unassignSchema = z.strictObject({ student_ids: studentIds });

export const getAdvisors = async (req, res) => res.json(await listAdvisors());

export const getAssignmentStudents = async (req, res) =>
  res.json(await listAssignmentStudents(req.validatedQuery));

export const putAssignments = async (req, res) =>
  res.json(await assignStudents(req, req.body));

export const postUnassign = async (req, res) =>
  res.json(await unassignStudents(req, req.body));
