import { Router } from "express";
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

const router = Router();

router.get("/health", (_req, res) => res.json({ success: true, data: { status: "OK", timestamp: new Date().toISOString() } }));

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

export default router;
