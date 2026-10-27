import { prisma } from "../db/prisma";
import { AlertService } from "../services/alert.service";
import { env } from "../config/env";
import { logger } from "../utils/logger";

const CHECK_INTERVAL_MS = 15_000;

/**
 * Emergency escalation timers (docs/14 §11, §14; docs/10 §15).
 * Caregiver → Trusted Contact → (Emergency Services marker) when the
 * responsible party does not acknowledge within the configured timeout.
 * Timeout values are configuration, never hard-coded in the frontend.
 */
async function checkOnce() {
  const now = Date.now();

  const pendingCaregiverAck = await prisma.alert.findMany({
    where: { severity: "EMERGENCY", status: "NOTIFIED", currentEscalationTier: "TIER_2_CAREGIVER" },
  });
  for (const alert of pendingCaregiverAck) {
    if (now - alert.detectedAt.getTime() >= env.CAREGIVER_ACK_TIMEOUT_MS) {
      await AlertService.escalateToTrustedContacts(alert.id);
    }
  }

  const pendingTrustedContactAck = await prisma.alert.findMany({
    where: { severity: "EMERGENCY", status: "ESCALATED", currentEscalationTier: "TIER_3_TRUSTED_CONTACT" },
  });
  for (const alert of pendingTrustedContactAck) {
    if (now - alert.detectedAt.getTime() >= env.CAREGIVER_ACK_TIMEOUT_MS + env.TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS) {
      await AlertService.escalateToEmergencyServices(alert.id);
    }
  }
}

export function startEscalationJob() {
  const interval = setInterval(() => {
    checkOnce().catch((err) => logger.error({ err }, "Escalation job failed"));
  }, CHECK_INTERVAL_MS);
  interval.unref();
  return interval;
}
