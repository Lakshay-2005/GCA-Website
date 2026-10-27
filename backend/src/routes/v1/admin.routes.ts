import { Router } from "express";
import { z } from "zod";
import { AdminController } from "../../controllers/admin.controller";
import { AdminOpsService } from "../../services/adminOps.service";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { authenticate } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/authorize.middleware";
import { validate } from "../../middleware/validate.middleware";
import { paginationQuerySchema } from "../../validators/pagination.schema";

const router = Router();
router.use(authenticate, requireRole("ADMIN"));

router.get("/system-health", AdminController.systemHealth);
router.get(
  "/users",
  validate({
    query: paginationQuerySchema.extend({
      role: z.enum(["ELDER", "CAREGIVER", "TRUSTED_CONTACT", "ADMIN"]).optional(),
      includeDeleted: z.enum(["true", "false"]).optional(),
    }),
  }),
  AdminController.listUsers,
);
router.post(
  "/users",
  validate({
    body: z.object({
      name: z.string().min(1).max(120),
      email: z.string().email(),
      password: z.string().min(8).max(128),
      role: z.enum(["CAREGIVER", "TRUSTED_CONTACT", "ADMIN"]),
      phone: z.string().max(32).optional(),
    }),
  }),
  AdminController.createUser,
);
router.patch(
  "/users/:userId",
  validate({
    params: z.object({ userId: z.string().uuid() }),
    body: z.object({
      name: z.string().min(1).max(120).optional(),
      email: z.string().email().optional(),
      phone: z.string().max(32).optional(),
    }),
  }),
  AdminController.updateUser,
);
router.patch(
  "/users/:userId/status",
  validate({ params: z.object({ userId: z.string().uuid() }), body: z.object({ status: z.enum(["ACTIVE", "DISABLED"]) }) }),
  AdminController.setUserStatus,
);
router.delete(
  "/users/:userId",
  validate({ params: z.object({ userId: z.string().uuid() }) }),
  AdminController.deleteUser,
);
router.get("/devices", AdminController.deviceInfrastructure);
router.get("/configuration", AdminController.getConfiguration);

const uuid = z.string().uuid();
const authOf = (req: Express.Request) => req.auth!;

router.get("/elders", asyncHandler(async (_req, res) => sendSuccess(res, await AdminOpsService.listElders())));
router.get("/relationships", asyncHandler(async (_req, res) => sendSuccess(res, await AdminOpsService.listRelationships())));
router.post(
  "/relationships/caregiver",
  validate({ body: z.object({ caregiverUserId: uuid, elderId: uuid, isPrimary: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => sendSuccess(res, await AdminOpsService.linkCaregiver(authOf(req), req.body), 201)),
);
router.patch(
  "/relationships/:kind/:id",
  validate({
    params: z.object({ kind: z.enum(["CAREGIVER", "TRUSTED_CONTACT"]), id: uuid }),
    body: z.object({ status: z.enum(["ACTIVE", "INACTIVE"]) }),
  }),
  asyncHandler(async (req, res) =>
    sendSuccess(res, await AdminOpsService.setRelationshipStatus(authOf(req), req.params.kind as "CAREGIVER" | "TRUSTED_CONTACT", req.params.id as string, req.body.status)),
  ),
);
router.post(
  "/devices",
  validate({ body: z.object({ deviceIdentifier: z.string().trim().min(3).max(120), firmwareVersion: z.string().max(60).optional() }) }),
  asyncHandler(async (req, res) => sendSuccess(res, await AdminOpsService.registerDevice(authOf(req), req.body), 201)),
);
router.post(
  "/devices/:deviceId/assign",
  validate({
    params: z.object({ deviceId: uuid }),
    body: z.object({ elderId: uuid, channelId: z.string().trim().min(1).max(32), readApiKey: z.string().trim().min(8).max(64).optional() }),
  }),
  asyncHandler(async (req, res) => sendSuccess(res, await AdminOpsService.assignDevice(authOf(req), req.params.deviceId as string, req.body))),
);
router.post(
  "/devices/:deviceId/unassign",
  validate({ params: z.object({ deviceId: uuid }) }),
  asyncHandler(async (req, res) => sendSuccess(res, await AdminOpsService.unassignDevice(authOf(req), req.params.deviceId as string))),
);

export default router;
