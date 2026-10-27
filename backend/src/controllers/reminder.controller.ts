import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { ReminderService } from "../services/reminder.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const ReminderController = {
  list: asyncHandler(async (req, res) => sendSuccess(res, await ReminderService.list(auth(req), req.params.elderId as string))),
  create: asyncHandler(async (req, res) =>
    sendSuccess(res, await ReminderService.create(auth(req), req.params.elderId as string, { text: req.body.text, dueAt: req.body.dueAt }), 201),
  ),
  cancel: asyncHandler(async (req, res) => sendSuccess(res, await ReminderService.cancel(auth(req), req.params.reminderId as string))),
};
