import { Router } from "express";
import { AuditController } from "../../controllers/audit.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/authorize.middleware";

const router = Router();
router.use(authenticate, requireRole("ADMIN"));

router.get("/", AuditController.list);

export default router;
