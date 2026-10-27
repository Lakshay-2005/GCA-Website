import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { TelemetryService } from "../services/telemetry.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const TelemetryController = {
  latest: asyncHandler(async (req, res) => sendSuccess(res, await TelemetryService.getLatestVitals(auth(req), req.params.elderId as string))),

  history: asyncHandler(async (req, res) => {
    const { from, to, page, limit } = req.query as unknown as { from?: string; to?: string; page: number; limit: number };
    const { items, total } = await TelemetryService.getHistoricalVitals(auth(req), req.params.elderId as string, {
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      page,
      limit,
    });
    res.json({ success: true, data: items, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  }),

  status: asyncHandler(async (req, res) => sendSuccess(res, await TelemetryService.getTelemetryStatus(auth(req), req.params.elderId as string))),
};
