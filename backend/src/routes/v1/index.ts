import { Router } from "express";
import { prisma } from "../../db/prisma";
import authRoutes from "./auth.routes";
import usersRoutes from "./users.routes";
import eldersRoutes from "./elders.routes";
import caregiverRoutes from "./caregiver.routes";
import trustedContactRoutes from "./trustedContact.routes";
import trustedContactsRoutes from "./trustedContacts.routes";
import devicesRoutes from "./devices.routes";
import alertsRoutes from "./alerts.routes";
import emergenciesRoutes from "./emergencies.routes";
import notificationsRoutes from "./notifications.routes";
import medicationsRoutes from "./medications.routes";
import reportsRoutes from "./reports.routes";
import voiceRoutes from "./voice.routes";
import auditRoutes from "./audit.routes";
import adminRoutes from "./admin.routes";
import remindersRoutes from "./reminders.routes";
import webhooksRoutes from "./webhooks.routes";
import { EmergencySettingsController } from "../../controllers/emergencySettings.controller";

const router = Router();

// Liveness: the process is serving HTTP. Readiness additionally checks the database.
router.get("/health", (_req, res) => res.json({ success: true, data: { status: "OK", timestamp: new Date().toISOString() } }));
router.get("/health/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ success: true, data: { status: "READY", database: "OK", timestamp: new Date().toISOString() } });
  } catch {
    res.status(503).json({ success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Database unavailable." } });
  }
});

// Wearable config pull (shared device key, plain text). No user session.
router.get("/device-config/:deviceIdentifier", EmergencySettingsController.deviceConfig);
router.get("/device-config/:deviceIdentifier/event/:seq", EmergencySettingsController.deviceEventState);

router.use("/auth", authRoutes);
router.use("/users", usersRoutes);
router.use("/elders", eldersRoutes);
router.use("/caregiver", caregiverRoutes);
router.use("/trusted-contact", trustedContactRoutes);
router.use("/trusted-contacts", trustedContactsRoutes);
router.use("/devices", devicesRoutes);
router.use("/alerts", alertsRoutes);
router.use("/emergencies", emergenciesRoutes);
router.use("/notifications", notificationsRoutes);
router.use("/medications", medicationsRoutes);
router.use("/reports", reportsRoutes);
router.use("/voice", voiceRoutes);
router.use("/audit-logs", auditRoutes);
router.use("/admin", adminRoutes);
router.use("/reminders", remindersRoutes);
router.use("/webhooks", webhooksRoutes);

export default router;
