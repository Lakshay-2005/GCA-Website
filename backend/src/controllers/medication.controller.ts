import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { MedicationService } from "../services/medication.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const MedicationController = {
  list: asyncHandler(async (req, res) =>
    sendSuccess(
      res,
      await MedicationService.list(auth(req), req.params.elderId as string, { includeInactive: req.query.includeInactive === "true" }),
    ),
  ),
  history: asyncHandler(async (req, res) => sendSuccess(res, await MedicationService.history(auth(req), req.params.medicationId as string))),
  create: asyncHandler(async (req, res) => sendSuccess(res, await MedicationService.create(auth(req), req.params.elderId as string, req.body), 201)),
  update: asyncHandler(async (req, res) => sendSuccess(res, await MedicationService.update(auth(req), req.params.medicationId as string, req.body))),
  remove: asyncHandler(async (req, res) => {
    await MedicationService.remove(auth(req), req.params.medicationId as string);
    sendSuccess(res, { removed: true });
  }),
  skip: asyncHandler(async (req, res) => sendSuccess(res, await MedicationService.skip(auth(req), req.params.medicationId as string, req.body.doseId))),
  snooze: asyncHandler(async (req, res) =>
    sendSuccess(res, await MedicationService.snooze(auth(req), req.params.medicationId as string, req.body.doseId, req.body.minutes)),
  ),
  confirm: asyncHandler(async (req, res) =>
    sendSuccess(res, await MedicationService.confirm(auth(req), req.params.medicationId as string, req.body?.doseId)),
  ),
};
