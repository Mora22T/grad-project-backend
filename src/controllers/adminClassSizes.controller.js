import { z } from "zod";
import {
  COMPONENTS,
  listClassSizes,
  removeOverride,
  setOverride,
  updateDefault,
} from "../services/adminClassSizes.service.js";

const id = z.coerce.number().int().positive();
const component = z.enum(COMPONENTS);
const size = z.number().int().min(1).max(500);

// PUT /api/admin/class-sizes/defaults/:component
export const defaultBodySchema = z.strictObject({
  size,
  is_provisional: z.boolean().optional(),
});

// PUT /api/admin/class-sizes/courses/:courseId/:component
export const overrideBodySchema = z.strictObject({ size });

export const getClassSizes = async (req, res) => res.json(await listClassSizes());

export const putDefault = async (req, res) =>
  res.json(
    await updateDefault(req, component.parse(req.params.component), req.body),
  );

export const putOverride = async (req, res) =>
  res.json(
    await setOverride(
      req,
      id.parse(req.params.courseId),
      component.parse(req.params.component),
      req.body.size,
    ),
  );

export const deleteOverride = async (req, res) =>
  res.json(
    await removeOverride(
      req,
      id.parse(req.params.courseId),
      component.parse(req.params.component),
    ),
  );
