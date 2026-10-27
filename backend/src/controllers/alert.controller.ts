import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { AlertService } from "../services/alert.service";
import { prisma } from "../db/prisma";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const AlertController = {
  list: asyncHandler(async (req, res) => {
    const filters = req.query as unknown as Parameters<typeof AlertService.list>[1];
    const { page, limit } = filters;
    const { items, total } = await AlertService.list(auth(req), filters);
    res.json({ success: true, data: items, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  }),

  get: asyncHandler(async (req, res) => sendSuccess(res, await AlertService.get(auth(req), req.params.alertId as string))),

  acknowledge: asyncHandler(async (req, res) => sendSuccess(res, await AlertService.acknowledge(auth(req), req.params.alertId as string))),

  resolve: asyncHandler(async (req, res) =>
    sendSuccess(res, await AlertService.resolve(auth(req), req.params.alertId as string, req.body?.resolutionNote)),
  ),

  cancelByElder: asyncHandler(async (req, res) => sendSuccess(res, await AlertService.cancelByElder(auth(req), req.params.alertId as string))),
  falsePositive: asyncHandler(async (req, res) =>
    sendSuccess(res, await AlertService.markFalsePositive(auth(req), req.params.alertId as string, req.body?.reason)),
  ),

  deliveries: asyncHandler(async (req, res) => sendSuccess(res, await AlertService.getDeliveries(auth(req), req.params.alertId as string))),

  timeline: asyncHandler(async (req, res) => sendSuccess(res, await AlertService.getTimeline(auth(req), req.params.alertId as string))),
};

export const EmergencyController = {
  triggerSos: asyncHandler(async (req, res) => {
    const a = auth(req);
    const elderId = req.body?.elderId ?? undefined;
    if (!elderId && a.role !== "ELDER") throw AppError.validation("elderId is required.");

    let targetElderId = elderId;
    if (!targetElderId) {
      const elder = await prisma.elder.findUnique({ where: { userId: a.userId } });
      if (!elder) throw AppError.notFound("Elder profile not found.");
      targetElderId = elder.id;
    }

    const result = await AlertService.triggerSOS(a, targetElderId, req.body?.source ?? "WEB_SOS");
    sendSuccess(res, result, 201);
  }),

  getActive: asyncHandler(async (req, res) => sendSuccess(res, await AlertService.getActiveEmergency(auth(req), req.params.elderId as string))),

  escalate: asyncHandler(async (req, res) => sendSuccess(res, await AlertService.manualEscalate(auth(req), req.params.emergencyId as string))),
};
