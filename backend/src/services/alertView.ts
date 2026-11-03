import { TRUSTED_CONTACT_VISIBLE_SEVERITIES } from "../domain/alertStateMachine";
import type { AlertSeverity, EscalationTier, Prisma } from "@prisma/client";

/**
 * Trusted-contact projection of an alert (REST and realtime share this so the
 * two paths cannot drift). Trusted contacts see only CRITICAL/EMERGENCY alerts
 * and never the sensor snapshot (vitals at the time of the event) unless the
 * elder granted HEART_RATE consent.
 */
const CONTACT_TIERS: readonly EscalationTier[] = ["TIER_3_TRUSTED_CONTACT", "TIER_4_EMERGENCY_SERVICES"];

/**
 * A trusted contact sees a CRITICAL/EMERGENCY alert only once it has actually escalated to them
 * (the caregiver did not acknowledge in time). An alert the caregiver handled within the window
 * never reaches the contact, now or in their history.
 */
export function isVisibleToTrustedContact(alert: {
  severity: AlertSeverity;
  currentEscalationTier?: unknown;
  trustedContactAcknowledgedAt?: unknown;
}): boolean {
  if (!TRUSTED_CONTACT_VISIBLE_SEVERITIES.includes(alert.severity)) return false;
  return CONTACT_TIERS.includes(alert.currentEscalationTier as EscalationTier) || alert.trustedContactAcknowledgedAt != null;
}

/** The same rule as a Prisma filter, for list/dashboard/report queries. */
export const TRUSTED_CONTACT_ALERT_WHERE: Prisma.AlertWhereInput = {
  severity: { in: [...TRUSTED_CONTACT_VISIBLE_SEVERITIES] },
  OR: [{ currentEscalationTier: { in: [...CONTACT_TIERS] } }, { trustedContactAcknowledgedAt: { not: null } }],
};

export function toTrustedContactAlert<T extends Record<string, unknown>>(alert: T, opts: { vitalsConsent: boolean }): T {
  const copy: Record<string, unknown> = { ...alert };
  delete copy.riskInfo;
  if (!opts.vitalsConsent) delete copy.sensorSnapshot;
  return copy as T;
}
