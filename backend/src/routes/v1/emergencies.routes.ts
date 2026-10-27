import { Router } from "express";
import { EmergencyController } from "../../controllers/alert.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { emergencyIdParamSchema, triggerSosSchema } from "../../validators/alert.schema";
import { emergencyRateLimiter } from "../../middleware/rateLimit.middleware";

const router = Router();
router.use(authenticate);

router.post("/sos", emergencyRateLimiter, validate({ body: triggerSosSchema }), EmergencyController.triggerSos);
router.post("/:emergencyId/escalate", validate({ params: emergencyIdParamSchema }), EmergencyController.escalate);

export default router;
