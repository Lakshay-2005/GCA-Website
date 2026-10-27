import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { NotificationService } from "../services/notification.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const NotificationController = {
  list: asyncHandler(async (req, res) => {
    const { page = 1, limit = 20, unreadOnly } = req.query as unknown as { page?: number; limit?: number; unreadOnly?: string };
    const { items, total } = await NotificationService.listForUser(auth(req), {
      page: Number(page),
      limit: Number(limit),
      unreadOnly: unreadOnly === "true",
    });
    res.json({ success: true, data: items, meta: { page: Number(page), limit: Number(limit), total, totalPages: Math.ceil(total / Number(limit)) } });
  }),

  markRead: asyncHandler(async (req, res) => sendSuccess(res, await NotificationService.markRead(auth(req), req.params.notificationId as string))),

  markAllRead: asyncHandler(async (req, res) => {
    await NotificationService.markAllRead(auth(req));
    sendSuccess(res, { updated: true });
  }),
};
