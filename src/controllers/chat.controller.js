import { z } from "zod";
import {
  listContacts,
  listConversations,
  listMessages,
  markConversationRead,
  sendMessage,
} from "../services/chat.service.js";

const id = z.coerce.number().int().positive();

export const messagesQuerySchema = z.strictObject({
  with: id,
  before: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const sendMessageSchema = z.strictObject({
  to: z.number().int().positive(),
  body: z.string().trim().min(1).max(2000),
});
export const readSchema = z.strictObject({ with: z.number().int().positive() });

export const getChatContacts = async (req, res) => res.json(await listContacts(req.user));
export const getChatConversations = async (req, res) => res.json(await listConversations(req.user));
export const getChatMessages = async (req, res) => {
  const { with: withId, ...paging } = req.validatedQuery;
  res.json(await listMessages(req.user, withId, paging));
};
export const postChatMessage = async (req, res) =>
  res.status(201).json(await sendMessage(req.user, req.body));
export const postChatRead = async (req, res) =>
  res.json(await markConversationRead(req.user, req.body.with));
