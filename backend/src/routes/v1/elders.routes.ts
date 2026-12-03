import { Router } from "express";
import { ElderController } from "../../controllers/elder.controller";
import { TelemetryController } from "../../controllers/telemetry.controller";
import { DetectorController } from "../../controllers/detector.controller";
import { BaselineController } from "../../controllers/baseline.controller";
import { EmergencyController } from "../../controllers/alert.controller";
import { MedicationController } from "../../controllers/medication.controller";
import { ReportController } from "../../controllers/report.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/authorize.middleware";
import { validate } from "../../middleware/validate.middleware";
import { elderIdParamSchema, updateElderSchema, addTrustedContactSchema, updateAccessPolicySchema, contactCaregiverSchema } from "../../validators/elder.schema";
import { historyQuerySchema } from "../../validators/telemetry.schema";
import { createMedicationSchema } from "../../validators/medication.schema";
import { createReminderSchema, generateReportSchema, listReportsQuerySchema } from "../../validators/report.schema";
import { ReminderController } from "../../controllers/reminder.controller";
import { EmergencySettingsController } from "../../controllers/emergencySettings.controller";
import { emergencySettingsSchema } from "../../validators/elder.schema";
import { sensitiveMutationRateLimiter } from "../../middleware/rateLimit.middleware";

const router = Router();
router.use(authenticate);

router.get("/", ElderController.list);
router.get("/:elderId", validate({ params: elderIdParamSchema }), ElderController.get);
router.patch("/:elderId", requireRole("CAREGIVER"), validate({ params: elderIdParamSchema, body: updateElderSchema }), ElderController.update);
router.get("/:elderId/dashboard", validate({ params: elderIdParamSchema }), ElderController.elderDashboard);

router.get("/:elderId/vitals/latest", validate({ params: elderIdParamSchema }), TelemetryController.latest);
router.get("/:elderId/vitals/history", validate({ params: elderIdParamSchema, query: historyQuerySchema }), TelemetryController.history);
router.get("/:elderId/baseline", validate({ params: elderIdParamSchema }), BaselineController.get);
router.get("/:elderId/detector", validate({ params: elderIdParamSchema }), DetectorController.get);
router.get("/:elderId/telemetry/status", validate({ params: elderIdParamSchema }), TelemetryController.status);

router.get("/:elderId/trusted-contacts", validate({ params: elderIdParamSchema }), ElderController.listTrustedContacts);
router.post(
  "/:elderId/trusted-contacts",
  validate({ params: elderIdParamSchema, body: addTrustedContactSchema }),
  ElderController.addTrustedContact,
);

router.get("/:elderId/access", validate({ params: elderIdParamSchema }), ElderController.getAccessPolicy);
router.patch("/:elderId/access", validate({ params: elderIdParamSchema, body: updateAccessPolicySchema }), ElderController.updateAccessPolicy);

router.get("/:elderId/emergency-settings", validate({ params: elderIdParamSchema }), EmergencySettingsController.get);
router.put(
  "/:elderId/emergency-settings",
  validate({ params: elderIdParamSchema, body: emergencySettingsSchema }),
  EmergencySettingsController.update,
);
router.get("/:elderId/emergency", validate({ params: elderIdParamSchema }), EmergencyController.getActive);

router.get("/:elderId/medications", validate({ params: elderIdParamSchema }), MedicationController.list);
router.post(
  "/:elderId/medications",
  requireRole("CAREGIVER"),
  validate({ params: elderIdParamSchema, body: createMedicationSchema }),
  MedicationController.create,
);

router.get("/:elderId/reports", validate({ params: elderIdParamSchema, query: listReportsQuerySchema }), ReportController.list);
router.post(
  "/:elderId/reports",
  sensitiveMutationRateLimiter,
  validate({ params: elderIdParamSchema, body: generateReportSchema }),
  ReportController.generate,
);

router.get("/:elderId/reminders", validate({ params: elderIdParamSchema }), ReminderController.list);
router.post("/:elderId/reminders", validate({ params: elderIdParamSchema, body: createReminderSchema }), ReminderController.create);

router.post(
  "/:elderId/contact-caregiver",
  requireRole("TRUSTED_CONTACT"),
  validate({ params: elderIdParamSchema, body: contactCaregiverSchema }),
  ElderController.contactCaregiver,
);

export default router;
