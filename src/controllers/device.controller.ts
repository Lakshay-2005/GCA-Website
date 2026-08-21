import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { DeviceService } from "../services/device.service";

function auth(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

export const DeviceController = {
  list: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.list(auth(req)))),
  get: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.get(auth(req), req.params.deviceId as string))),
  register: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.register(auth(req), req.body), 201)),
  assign: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.assign(auth(req), req.params.deviceId as string, req.body))),
  unassign: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.unassign(auth(req), req.params.deviceId as string))),
  status: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.status(auth(req), req.params.deviceId as string))),
  update: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.update(auth(req), req.params.deviceId as string, req.body))),
  setStatus: asyncHandler(async (req, res) =>
    sendSuccess(res, await DeviceService.setStatus(auth(req), req.params.deviceId as string, req.body.status)),
  ),
  remove: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.remove(auth(req), req.params.deviceId as string))),
  simulate: asyncHandler(async (req, res) => sendSuccess(res, await DeviceService.simulate(auth(req), req.params.deviceId as string, req.body))),
};
