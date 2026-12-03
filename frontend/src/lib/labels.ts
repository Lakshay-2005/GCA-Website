import type { Alert, AlertStatus, AlertType } from "@/types/api";

/** Human wording for every enum the UI shows. Raw enum strings never reach the screen. */
export const ALERT_TYPE_LABEL: Record<AlertType, string> = {
  FALL: "Possible fall",
  SOS: "Help requested (SOS)",
  DEVICE_OFFLINE: "Wearable offline",
  TELEMETRY_STALE: "Readings delayed",
  HEALTH_ANOMALY: "Health alert",
  MEDICATION_MISSED: "Missed medicine",
  SYSTEM: "System alert",
};

export const ALERT_STATUS_LABEL: Record<AlertStatus, string> = {
  DETECTED: "Detected",
  PENDING_CONFIRMATION: "Being confirmed",
  CONFIRMED: "Confirmed",
  NOTIFIED: "Waiting for caregiver",
  ACKNOWLEDGED: "Someone is responding",
  ESCALATING: "Escalating",
  ESCALATED: "Escalated to trusted contacts",
  RESOLVED: "Resolved",
  CANCELLED: "Cancelled",
  FALSE_POSITIVE: "False alarm",
};

const CLOSED: AlertStatus[] = ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"];
export const isAlertOpen = (a: Pick<Alert, "status">) => !CLOSED.includes(a.status);

/** One sentence describing where an alert is right now, built only from recorded facts. */
export function alertStage(a: Alert): string {
  if (a.status === "RESOLVED") return "Resolved by a caregiver.";
  if (a.status === "FALSE_POSITIVE") return "Marked as a false alarm by a caregiver.";
  if (a.status === "CANCELLED") return "Cancelled — they said they are OK.";
  const responders = [a.acknowledgedAt && "the caregiver", a.trustedContactAcknowledgedAt && "a trusted contact"].filter(Boolean);
  if (responders.length) return `Acknowledged by ${responders.join(" and ")} — still open until resolved.`;
  if (a.currentEscalationTier === "TIER_4_EMERGENCY_SERVICES") return "Nobody has acknowledged yet. GCA has not contacted emergency services.";
  if (a.trustedContactNotifiedAt) return "Caregiver did not respond in time — trusted contacts have been alerted.";
  if (a.caregiverNotifiedAt) return "Caregiver has been alerted and has not acknowledged yet.";
  return "Detected.";
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "Today 8:00 PM", "Tomorrow 8:00 AM", "Yesterday 7:41 PM" or "27 Oct, 8:00 PM". */
export function dayTime(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = typeof input === "string" ? new Date(input) : input;
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return `Today ${time}`;
  if (sameDay(d, tomorrow)) return `Tomorrow ${time}`;
  if (sameDay(d, yesterday)) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

export function isToday(input: string | Date): boolean {
  return sameDay(typeof input === "string" ? new Date(input) : input, new Date());
}
