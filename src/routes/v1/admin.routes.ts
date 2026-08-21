import { Router } from "express";
import { z } from "zod";
import { AdminController } from "../../controllers/admin.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/authorize.middleware";
import { validate } from "../../middleware/validate.middleware";

const router = Router();
router.use(authenticate, requireRole("ADMIN"));

router.get("/system-health", AdminController.systemHealth);
router.get("/users", AdminController.listUsers);
router.patch(
  "/users/:userId/status",
  validate({ params: z.object({ userId: z.string().uuid() }), body: z.object({ status: z.enum(["ACTIVE", "DISABLED"]) }) }),
  AdminController.setUserStatus,
);
router.get("/devices", AdminController.deviceInfrastructure);
router.get("/configuration", AdminController.getConfiguration);

export default router;
