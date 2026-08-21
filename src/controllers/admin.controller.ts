import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { AdminService } from "../services/admin.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const AdminController = {
  systemHealth: asyncHandler(async (_req, res) => sendSuccess(res, await AdminService.systemHealth())),

  listUsers: asyncHandler(async (req, res) => {
    const { page = 1, limit = 25, role } = req.query as unknown as { page?: number; limit?: number; role?: string };
    const { items, total } = await AdminService.listUsers({ page: Number(page), limit: Number(limit), role });
    res.json({ success: true, data: items, meta: { page: Number(page), limit: Number(limit), total, totalPages: Math.ceil(total / Number(limit)) } });
  }),

  setUserStatus: asyncHandler(async (req, res) =>
    sendSuccess(res, await AdminService.setUserStatus(auth(req), req.params.userId as string, req.body.status)),
  ),

  deviceInfrastructure: asyncHandler(async (_req, res) => sendSuccess(res, await AdminService.deviceInfrastructure())),

  getConfiguration: asyncHandler(async (_req, res) => sendSuccess(res, await AdminService.getConfiguration())),
};
