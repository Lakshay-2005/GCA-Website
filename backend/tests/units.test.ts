import { describe, expect, it } from "vitest";
import { ALLOWED_FROM, canTransition, isEscalationDue, isTerminal, ackDeadlineFrom } from "../src/domain/alertStateMachine";
import { classifyFallSample } from "../src/services/telemetry.service";
import { zonedTimeToUtc, localDateKey, formatTimeInZone } from "../src/utils/timezone";
import { scheduledInstants } from "../src/services/medication.service";
import { parseReminderTime, reminderSubject } from "../src/services/reminder.service";
import { mapExotelStatus, isRetryableExotelFailure } from "../src/integrations/sms/exotel.provider";
import { renderSms } from "../src/integrations/sms/templates";
import { maskDestination, normalizePhone } from "../src/utils/phone";
import { retryDelayMs } from "../src/services/delivery.service";
import { toTrustedContactAlert, isVisibleToTrustedContact } from "../src/services/alertView";

describe("alert state machine", () => {
  it("never leaves a terminal state", () => {
    for (const status of ["RESOLVED", "FALSE_POSITIVE", "CANCELLED"] as const) {
      expect(isTerminal(status)).toBe(true);
      for (const action of Object.keys(ALLOWED_FROM) as (keyof typeof ALLOWED_FROM)[]) {
        expect(canTransition(action, status)).toBe(false);
      }
    }
  });

  it("only escalates unacknowledged NOTIFIED alerts once the deadline is reached (inclusive)", () => {
    const deadline = new Date("2026-10-27T10:01:00Z");
    const base = { status: "NOTIFIED" as const, acknowledgedAt: null, ackDeadlineAt: deadline };
    expect(isEscalationDue(base, new Date(deadline.getTime() - 1))).toBe(false);
    expect(isEscalationDue(base, deadline)).toBe(true);
    expect(isEscalationDue({ ...base, acknowledgedAt: new Date() }, deadline)).toBe(false);
    expect(isEscalationDue({ ...base, status: "ACKNOWLEDGED" }, deadline)).toBe(false);
    expect(isEscalationDue({ ...base, ackDeadlineAt: null }, deadline)).toBe(false);
  });

  it("computes the deadline from the caregiver-notification time", () => {
    const notified = new Date("2026-10-27T10:00:00Z");
    expect(ackDeadlineFrom(notified, 60_000).toISOString()).toBe("2026-10-27T10:01:00.000Z");
  });

  it("acknowledgement never closes; a caregiver may still acknowledge after a trusted contact did", () => {
    expect(canTransition("caregiverAcknowledge", "ACKNOWLEDGED")).toBe(true); // guarded by acknowledgedAt IS NULL
    expect(canTransition("caregiverAcknowledge", "RESOLVED")).toBe(false);
    expect(canTransition("resolve", "ACKNOWLEDGED")).toBe(true);
  });
});

describe("fall incident classification", () => {
  const fall = (extra: object) => ({ heartRate: null, spo2: null, wifiRssi: null, timestamp: "2026-10-27T10:00:00Z", fallStatus: true, ...extra });
  const prev = (o: Partial<{ lastFallStatus: boolean | null; lastFallEventSeq: number | null; fallSeqEpoch: number }>) => ({
    lastFallStatus: null,
    lastFallEventSeq: null,
    fallSeqEpoch: 0,
    ...o,
  });

  it("treats each firmware event sequence as one incident, without a time window", () => {
    expect(classifyFallSample(prev({}), fall({ fallEventSeq: 1 }))).toMatchObject({ isNew: true, sourceEventId: "fall-seq:0:1" });
    // Held / re-uploaded flag for the same incident:
    expect(classifyFallSample(prev({ lastFallStatus: true, lastFallEventSeq: 1 }), fall({ fallEventSeq: 1 }))?.isNew).toBe(false);
    // A genuine second fall seconds later is still new:
    expect(classifyFallSample(prev({ lastFallStatus: true, lastFallEventSeq: 1 }), fall({ fallEventSeq: 2 }))?.isNew).toBe(true);
  });

  it("starts a new epoch when the firmware sequence restarts, so ids are never reused", () => {
    const r = classifyFallSample(prev({ lastFallEventSeq: 7, fallSeqEpoch: 2 }), fall({ fallEventSeq: 1 }));
    expect(r).toMatchObject({ isNew: true, sequenceRestarted: true, epoch: 3, sourceEventId: "fall-seq:3:1" });
  });

  it("keeps simulated falls in their own id space", () => {
    expect(classifyFallSample(prev({}), fall({ fallEventSeq: 1, simulated: true }))?.sourceEventId).toBe("sim-seq:0:1");
  });

  it("uses rising edges for legacy firmware without a sequence number", () => {
    expect(classifyFallSample(prev({ lastFallStatus: false }), fall({ entryId: 10 }))).toMatchObject({ isNew: true, sourceEventId: "ts-entry:10" });
    expect(classifyFallSample(prev({ lastFallStatus: true }), fall({ entryId: 11 }))?.isNew).toBe(false);
    expect(classifyFallSample(prev({ lastFallStatus: true }), fall({ fallStatus: false }))).toBeNull();
  });
});

describe("timezone-safe schedules", () => {
  it("interprets schedule times in the elder's timezone, independent of the server", () => {
    expect(zonedTimeToUtc("2026-10-27", "08:00", "Asia/Kolkata").toISOString()).toBe("2026-10-27T02:30:00.000Z");
    expect(zonedTimeToUtc("2026-07-01", "08:00", "America/New_York").toISOString()).toBe("2026-07-01T12:00:00.000Z");
    expect(zonedTimeToUtc("2026-12-01", "08:00", "America/New_York").toISOString()).toBe("2026-12-01T13:00:00.000Z");
  });

  it("uses the elder's local calendar date near midnight", () => {
    const now = new Date("2026-10-27T20:00:00Z"); // 01:30 on Oct 28 in India
    expect(localDateKey(now, "Asia/Kolkata")).toBe("2026-10-28");
    const instants = scheduledInstants(["08:00"], "Asia/Kolkata", now);
    expect(instants.map((d) => d.toISOString())).toEqual(["2026-10-28T02:30:00.000Z", "2026-10-29T02:30:00.000Z"]);
    expect(formatTimeInZone(instants[0]!, "Asia/Kolkata")).toBe("08:00");
  });
});

describe("voice reminder parsing", () => {
  const now = new Date("2026-10-27T10:00:00Z"); // 15:30 IST
  it("parses relative and absolute times", () => {
    expect(parseReminderTime("remind me in 20 minutes to drink water", now, "Asia/Kolkata")?.toISOString()).toBe("2026-10-27T10:20:00.000Z");
    expect(parseReminderTime("remind me at 5 pm to call Anika", now, "Asia/Kolkata")?.toISOString()).toBe("2026-10-27T11:30:00.000Z");
    // 9 am already passed today in India → tomorrow
    expect(parseReminderTime("remind me at 9 am", now, "Asia/Kolkata")?.toISOString()).toBe("2026-10-28T03:30:00.000Z");
  });
  it("returns null instead of inventing a time", () => {
    expect(parseReminderTime("remind me to call Anika", now, "Asia/Kolkata")).toBeNull();
    expect(parseReminderTime("remind me at 25:00", now, "Asia/Kolkata")).toBeNull();
  });
  it("extracts the subject", () => {
    expect(reminderSubject("remind me at 5 pm to call Anika")).toBe("call Anika");
    expect(reminderSubject("remind me in 10 minutes")).toBe("Reminder");
  });
});

describe("SMS provider mapping and templates", () => {
  it("only maps confirmed handset delivery to DELIVERED", () => {
    expect(mapExotelStatus("sent", "DELIVERED_TO_HANDSET")).toBe("DELIVERED");
    expect(mapExotelStatus("sent", "DELIVERED_TO_OPERATOR")).toBe("ACCEPTED");
    expect(mapExotelStatus("queued", "PENDING_TO_OPERATOR")).toBe("ACCEPTED");
    expect(mapExotelStatus("failed-dnd", "FAILED_REJECTED_DND")).toBe("FAILED");
    expect(mapExotelStatus("weird", null)).toBe("UNKNOWN");
  });
  it("retries only transient failures", () => {
    expect(isRetryableExotelFailure("FAILED_SUBSCRIBER_UNAVAILABLE")).toBe(true);
    expect(isRetryableExotelFailure("TEMPLATE_BLOCKED_BY_DLT")).toBe(false);
  });
  it("renders short messages without vitals and with a bounded name", () => {
    const body = renderSms("CAREGIVER_ALERT", { alertType: "FALL", elderName: "Ram Mittal", reference: "abcdef123456" });
    expect(body).toBe("GCA ALERT: possible fall for Ram. Open the GCA app now to acknowledge. Ref ABCDEF12");
    expect(body.length).toBeLessThan(160);
    expect(renderSms("TRUSTED_CONTACT_ESCALATION", { alertType: "SOS", elderName: "Ram", reference: "x" })).toContain("not acknowledged");
  });
  it("normalizes and masks phone numbers", () => {
    expect(normalizePhone("+91-98000 00001")).toBe("+919800000001");
    expect(normalizePhone("9800000001")).toBe("+919800000001");
    expect(normalizePhone("12")).toBeNull();
    expect(maskDestination("+919800000001")).toBe("+91******0001");
  });
  it("backs off exponentially with a cap", () => {
    expect(retryDelayMs(1, 1000)).toBe(1000);
    expect(retryDelayMs(3, 1000)).toBe(4000);
    expect(retryDelayMs(30, 1000)).toBe(600_000);
  });
});

describe("trusted-contact alert projection", () => {
  it("hides non-critical alerts and strips snapshots without vitals consent", () => {
    expect(isVisibleToTrustedContact({ severity: "WARNING" })).toBe(false);
    expect(isVisibleToTrustedContact({ severity: "EMERGENCY" })).toBe(false); // not escalated to the contact yet
    expect(isVisibleToTrustedContact({ severity: "EMERGENCY", currentEscalationTier: "TIER_3_TRUSTED_CONTACT" })).toBe(true);
    const alert = { id: "a", severity: "EMERGENCY", sensorSnapshot: { heartRate: 80 }, riskInfo: { x: 1 } };
    expect(toTrustedContactAlert(alert, { vitalsConsent: false })).toEqual({ id: "a", severity: "EMERGENCY" });
    expect(toTrustedContactAlert(alert, { vitalsConsent: true })).toEqual({ id: "a", severity: "EMERGENCY", sensorSnapshot: { heartRate: 80 } });
  });
});
