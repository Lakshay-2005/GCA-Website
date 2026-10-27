import { TRUSTED_CONTACT_VISIBLE_SEVERITIES } from "../domain/alertStateMachine";
import type { AlertSeverity } from "@prisma/client";

/**
 * Trusted-contact projection of an alert (REST and realtime share this so the
 * two paths cannot drift). Trusted contacts see only CRITICAL/EMERGENCY alerts
 * and never the sensor snapshot (vitals at the time of the event) unless the
 * elder granted HEART_RATE consent.
 */
export function isVisibleToTrustedContact(alert: { severity: AlertSeverity }): boolean {
  return TRUSTED_CONTACT_VISIBLE_SEVERITIES.includes(alert.severity);
}

export function toTrustedContactAlert<T extends Record<string, unknown>>(alert: T, opts: { vitalsConsent: boolean }): T {
  const copy: Record<string, unknown> = { ...alert };
  delete copy.riskInfo;
  if (!opts.vitalsConsent) delete copy.sensorSnapshot;
  return copy as T;
}
