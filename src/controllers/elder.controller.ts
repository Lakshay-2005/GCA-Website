import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { ElderService } from "../services/elder.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const ElderController = {
  list: asyncHandler(async (req, res) => sendSuccess(res, await ElderService.listAccessible(auth(req)))),

  get: asyncHandler(async (req, res) => sendSuccess(res, await ElderService.getElder(auth(req), req.params.elderId as string))),

  update: asyncHandler(async (req, res) =>
    sendSuccess(res, await ElderService.updateElder(auth(req), req.params.elderId as string, req.body)),
  ),

  createByCaregiver: asyncHandler(async (req, res) => sendSuccess(res, await ElderService.createByCaregiver(auth(req), req.body), 201)),

  caregiverDashboard: asyncHandler(async (req, res) => sendSuccess(res, await ElderService.getCaregiverDashboard(auth(req)))),

  elderDashboard: asyncHandler(async (req, res) =>
    sendSuccess(res, await ElderService.getElderDashboard(auth(req), req.params.elderId as string)),
  ),

  trustedContactDashboard: asyncHandler(async (req, res) => sendSuccess(res, await ElderService.getTrustedContactDashboard(auth(req)))),

  listTrustedContacts: asyncHandler(async (req: Request, res: Response) =>
    sendSuccess(res, await ElderService.listTrustedContacts(auth(req), req.params.elderId as string)),
  ),

  addTrustedContact: asyncHandler(async (req, res) =>
    sendSuccess(res, await ElderService.addTrustedContact(auth(req), req.params.elderId as string, req.body), 201),
  ),

  removeTrustedContact: asyncHandler(async (req, res) => {
    await ElderService.removeTrustedContact(auth(req), req.params.contactId as string);
    sendSuccess(res, { removed: true });
  }),

  getAccessPolicy: asyncHandler(async (req, res) =>
    sendSuccess(res, await ElderService.getAccessPolicy(auth(req), req.params.elderId as string)),
  ),

  updateAccessPolicy: asyncHandler(async (req, res) => {
    const { granteeUserId, updates } = req.body;
    sendSuccess(res, await ElderService.updateAccessPolicy(auth(req), req.params.elderId as string, granteeUserId, updates));
  }),

  contactCaregiver: asyncHandler(async (req, res) =>
    sendSuccess(res, await ElderService.contactCaregiver(auth(req), req.params.elderId as string, req.body?.message)),
  ),
};
