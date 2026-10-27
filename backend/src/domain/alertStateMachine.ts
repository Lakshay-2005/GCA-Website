import type { AlertSeverity, AlertStatus, AlertType } from "@prisma/client";

/**
 * Alert lifecycle (docs/SMS_AND_ESCALATION.md).
 *
 *   DETECTED ──notify──▶ NOTIFIED ──caregiver ack──────────▶ ACKNOWLEDGED
 *                           │                                    ▲
 *                           └─ack deadline passed─▶ ESCALATED ───┘ (caregiver or trusted-contact ack)
 *
 *   Any open state ──resolve──▶ RESOLVED
 *   Any open state ──false positive──▶ FALSE_POSITIVE
 *   Open FALL/SOS ──elder "I'm OK"──▶ CANCELLED
 *
 * Acknowledgement never closes an alert. Only RESOLVED / FALSE_POSITIVE /
 * CANCELLED are terminal, and no transition leaves a terminal state, so late
 * or out-of-order events cannot regress an alert.
 *
 * Legacy statuses (PENDING_CONFIRMATION, CONFIRMED, ESCALATING) are kept in the
 * enum for historic rows; they are treated as open and may move forward.
 */

export const TERMINAL_STATUSES: readonly AlertStatus[] = ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"];
export const OPEN_STATUSES: readonly AlertStatus[] = [
  "DETECTED",
  "PENDING_CONFIRMATION",
  "CONFIRMED",
  "NOTIFIED",
  "ACKNOWLEDGED",
  "ESCALATING",
  "ESCALATED",
];

/** Statuses from which each action is permitted. Used as `where.status.in` in conditional updates. */
export const ALLOWED_FROM = {
  notify: ["DETECTED", "PENDING_CONFIRMATION", "CONFIRMED"],
  // ACKNOWLEDGED is included so a caregiver can still record their own acknowledgement after a
  // trusted contact acknowledged; the claim also requires acknowledgedAt IS NULL.
  caregiverAcknowledge: ["DETECTED", "PENDING_CONFIRMATION", "CONFIRMED", "NOTIFIED", "ACKNOWLEDGED", "ESCALATING", "ESCALATED"],
  trustedContactAcknowledge: ["NOTIFIED", "ESCALATING", "ESCALATED", "ACKNOWLEDGED"],
  escalateToTrustedContacts: ["NOTIFIED"],
  resolve: OPEN_STATUSES,
  falsePositive: OPEN_STATUSES,
  elderCancel: OPEN_STATUSES,
} as const satisfies Record<string, readonly AlertStatus[]>;

export type AlertAction = keyof typeof ALLOWED_FROM;

export function isTerminal(status: AlertStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export function canTransition(action: AlertAction, from: AlertStatus): boolean {
  return (ALLOWED_FROM[action] as readonly AlertStatus[]).includes(from);
}

/** Only EMERGENCY alerts run the timed caregiver → trusted-contact escalation. */
export function escalatesAutomatically(severity: AlertSeverity): boolean {
  return severity === "EMERGENCY";
}

/** Severities a trusted contact may see (REST and realtime). */
export const TRUSTED_CONTACT_VISIBLE_SEVERITIES: readonly AlertSeverity[] = ["CRITICAL", "EMERGENCY"];

export function ackDeadlineFrom(notifiedAt: Date, timeoutMs: number): Date {
  return new Date(notifiedAt.getTime() + timeoutMs);
}

/** True when the escalation worker may escalate: deadline reached and still unacknowledged. */
export function isEscalationDue(
  alert: { status: AlertStatus; acknowledgedAt: Date | null; ackDeadlineAt: Date | null },
  now: Date,
): boolean {
  return (
    canTransition("escalateToTrustedContacts", alert.status) &&
    alert.acknowledgedAt === null &&
    alert.ackDeadlineAt !== null &&
    alert.ackDeadlineAt.getTime() <= now.getTime()
  );
}

/** Alert types the elder may cancel themselves ("I'm OK" / "I did not fall"). */
export const ELDER_CANCELLABLE_TYPES: readonly AlertType[] = ["FALL", "SOS"];
