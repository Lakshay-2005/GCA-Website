import { Router } from "express";
import { z } from "zod";
import { AdminController } from "../../controllers/admin.controller";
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

export default router;
