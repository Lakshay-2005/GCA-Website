import { Router } from "express";
import { AlertController } from "../../controllers/alert.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { sensitiveMutationRateLimiter } from "../../middleware/rateLimit.middleware";
import { alertIdParamSchema, falsePositiveSchema, listAlertsQuerySchema, resolveAlertSchema } from "../../validators/alert.schema";

const router = Router();
router.use(authenticate);

router.get("/", validate({ query: listAlertsQuerySchema }), AlertController.list);
router.get("/:alertId", validate({ params: alertIdParamSchema }), AlertController.get);
router.post("/:alertId/acknowledge", sensitiveMutationRateLimiter, validate({ params: alertIdParamSchema }), AlertController.acknowledge);
router.post("/:alertId/resolve", sensitiveMutationRateLimiter, validate({ params: alertIdParamSchema, body: resolveAlertSchema }), AlertController.resolve);
router.post("/:alertId/false-positive", sensitiveMutationRateLimiter, validate({ params: alertIdParamSchema, body: falsePositiveSchema }), AlertController.falsePositive);
router.post("/:alertId/cancel", sensitiveMutationRateLimiter, validate({ params: alertIdParamSchema }), AlertController.cancelByElder);
router.get("/:alertId/deliveries", validate({ params: alertIdParamSchema }), AlertController.deliveries);
router.get("/:alertId/timeline", validate({ params: alertIdParamSchema }), AlertController.timeline);

export default router;
