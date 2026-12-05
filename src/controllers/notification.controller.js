import { z } from "zod";
import {
  dismiss,
  listNotifications,
  markAllRead,
  markRead,
} from "../services/notification.service.js";

const id = z.coerce.number().int().positive();

// GET /api/notifications. severity is one value or a comma list ("warning,action_required").
export const notificationsQuerySchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  type: z.string().trim().max(40).optional(),
  severity: z.string().trim().max(80).optional(),
  is_read: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
});

export const getNotifications = async (req, res) =>
  res.json(await listNotifications(req.user.id, req.validatedQuery));

export const postNotificationRead = async (req, res) =>
  res.json(await markRead(req.user.id, id.parse(req.params.id)));

export const postNotificationsReadAll = async (req, res) =>
  res.json(await markAllRead(req.user.id));

export const postNotificationDismiss = async (req, res) =>
  res.json(await dismiss(req.user.id, id.parse(req.params.id)));
