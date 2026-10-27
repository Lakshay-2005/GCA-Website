import { Router } from "express";
import { AuditController } from "../../controllers/audit.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/authorize.middleware";
import { validate } from "../../middleware/validate.middleware";
import { paginationQuerySchema } from "../../validators/pagination.schema";
import { z } from "zod";

const router = Router();
router.use(authenticate, requireRole("ADMIN"));

router.get(
  "/",
  validate({ query: paginationQuerySchema.extend({ actorUserId: z.string().uuid().optional(), resourceType: z.string().max(60).optional() }) }),
  AuditController.list,
);

export default router;
