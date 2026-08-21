import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { ReportService } from "../services/report.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const ReportController = {
  list: asyncHandler(async (req, res) => {
    const { from, to } = req.query as { from?: string; to?: string };
    sendSuccess(
      res,
      await ReportService.list(auth(req), req.params.elderId as string, { from: from ? new Date(from) : undefined, to: to ? new Date(to) : undefined }),
    );
  }),

  get: asyncHandler(async (req, res) => sendSuccess(res, await ReportService.get(auth(req), req.params.reportId as string))),
};
