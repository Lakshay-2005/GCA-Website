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
    const { page = 1, limit = 25, role, includeDeleted } = req.query as unknown as {
      page?: number;
      limit?: number;
      role?: string;
      includeDeleted?: string;
    };
    const { items, total } = await AdminService.listUsers({
      page: Number(page),
      limit: Number(limit),
      role,
      includeDeleted: includeDeleted === "true",
    });
    res.json({ success: true, data: items, meta: { page: Number(page), limit: Number(limit), total, totalPages: Math.ceil(total / Number(limit)) } });
  }),

  createUser: asyncHandler(async (req, res) => sendSuccess(res, await AdminService.createUser(auth(req), req.body), 201)),

  updateUser: asyncHandler(async (req, res) =>
    sendSuccess(res, await AdminService.updateUser(auth(req), req.params.userId as string, req.body)),
  ),

  setUserStatus: asyncHandler(async (req, res) =>
    sendSuccess(res, await AdminService.setUserStatus(auth(req), req.params.userId as string, req.body.status)),
  ),

  deleteUser: asyncHandler(async (req, res) =>
    sendSuccess(res, await AdminService.deleteUser(auth(req), req.params.userId as string)),
  ),

  deviceInfrastructure: asyncHandler(async (_req, res) => sendSuccess(res, await AdminService.deviceInfrastructure())),

  getConfiguration: asyncHandler(async (_req, res) => sendSuccess(res, await AdminService.getConfiguration())),
};
