import { Router } from "express";
import { ElderController } from "../../controllers/elder.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/authorize.middleware";
import { validate } from "../../middleware/validate.middleware";
import { createElderSchema } from "../../validators/elder.schema";

const router = Router();
router.use(authenticate, requireRole("CAREGIVER"));

router.get("/dashboard", ElderController.caregiverDashboard);
router.post("/elders", validate({ body: createElderSchema }), ElderController.createByCaregiver);

export default router;
