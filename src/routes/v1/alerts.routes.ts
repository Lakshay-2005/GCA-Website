import { Router } from "express";
import { AlertController } from "../../controllers/alert.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { alertIdParamSchema, falsePositiveSchema, listAlertsQuerySchema, resolveAlertSchema } from "../../validators/alert.schema";

const router = Router();
router.use(authenticate);

router.get("/", validate({ query: listAlertsQuerySchema }), AlertController.list);
router.get("/:alertId", validate({ params: alertIdParamSchema }), AlertController.get);
router.post("/:alertId/acknowledge", validate({ params: alertIdParamSchema }), AlertController.acknowledge);
router.post("/:alertId/resolve", validate({ params: alertIdParamSchema, body: resolveAlertSchema }), AlertController.resolve);
router.post("/:alertId/false-positive", validate({ params: alertIdParamSchema, body: falsePositiveSchema }), AlertController.falsePositive);
router.get("/:alertId/timeline", validate({ params: alertIdParamSchema }), AlertController.timeline);

export default router;
