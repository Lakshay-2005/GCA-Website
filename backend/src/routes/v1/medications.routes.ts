import { Router } from "express";
import { MedicationController } from "../../controllers/medication.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { confirmMedicationSchema, medicationIdParamSchema, skipDoseSchema, snoozeDoseSchema, updateMedicationSchema } from "../../validators/medication.schema";

const router = Router();
router.use(authenticate);

router.get("/:medicationId/history", validate({ params: medicationIdParamSchema }), MedicationController.history);
router.patch("/:medicationId", validate({ params: medicationIdParamSchema, body: updateMedicationSchema }), MedicationController.update);
router.delete("/:medicationId", validate({ params: medicationIdParamSchema }), MedicationController.remove);
router.post("/:medicationId/confirm", validate({ params: medicationIdParamSchema, body: confirmMedicationSchema }), MedicationController.confirm);
router.post("/:medicationId/skip", validate({ params: medicationIdParamSchema, body: skipDoseSchema }), MedicationController.skip);
router.post("/:medicationId/snooze", validate({ params: medicationIdParamSchema, body: snoozeDoseSchema }), MedicationController.snooze);

export default router;
