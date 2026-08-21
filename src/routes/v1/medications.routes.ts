import { Router } from "express";
import { MedicationController } from "../../controllers/medication.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { confirmMedicationSchema, medicationIdParamSchema, updateMedicationSchema } from "../../validators/medication.schema";

const router = Router();
router.use(authenticate);

router.get("/:medicationId/history", validate({ params: medicationIdParamSchema }), MedicationController.history);
router.patch("/:medicationId", validate({ params: medicationIdParamSchema, body: updateMedicationSchema }), MedicationController.update);
router.delete("/:medicationId", validate({ params: medicationIdParamSchema }), MedicationController.remove);
router.post("/:medicationId/confirm", validate({ params: medicationIdParamSchema, body: confirmMedicationSchema }), MedicationController.confirm);

export default router;
