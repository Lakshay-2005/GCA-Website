import { Router } from "express";
import { ElderController } from "../../controllers/elder.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/authorize.middleware";

const router = Router();
router.use(authenticate, requireRole("TRUSTED_CONTACT"));

router.get("/dashboard", ElderController.trustedContactDashboard);

export default router;
