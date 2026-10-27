import type { Request } from "express";
import type { ReportType } from "@prisma/client";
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
    const { type, page, limit } = req.query as unknown as { type?: ReportType; page: number; limit: number };
    const { items, total, availableTypes } = await ReportService.list(auth(req), req.params.elderId as string, { type, page, limit });
    res.json({ success: true, data: items, meta: { page, limit, total, totalPages: Math.ceil(total / limit), availableTypes } });
  }),

  generate: asyncHandler(async (req, res) => {
    const { type, from, to } = req.body as { type: ReportType; from?: Date; to?: Date };
    sendSuccess(res, await ReportService.generate(auth(req), req.params.elderId as string, { type, from, to }), 201);
  }),

  get: asyncHandler(async (req, res) => sendSuccess(res, await ReportService.get(auth(req), req.params.reportId as string))),
};
