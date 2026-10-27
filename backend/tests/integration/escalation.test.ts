import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { env } from "../../src/config/env";
import { AlertService } from "../../src/services/alert.service";
import { DeliveryService } from "../../src/services/delivery.service";
import { TelemetryService } from "../../src/services/telemetry.service";
import { setSmsProviderForTests, type SmsProvider } from "../../src/integrations/sms";
import { makeHousehold, sleep } from "./helpers";

/**
 * Emergency escalation state machine against a real PostgreSQL database.
 * SMS uses the mock provider or an in-test fake — no real messages are sent.
 */
const app = createApp();

async function sos(elderToken: string) {
  const res = await request(app).post("/api/v1/emergencies/sos").set("Authorization", `Bearer ${elderToken}`).send({});
  expect(res.status).toBe(201);
  return res.body.data as { id: string; status: string; ackDeadlineAt: string; caregiverNotifiedAt: string };
}

async function settleDeliveries() {
  await sleep(50);
  await DeliveryService.processDue();
}

afterEach(() => setSmsProviderForTests(null));
afterAll(async () => {
  await sleep(100);
  await prisma.$disconnect();
});

describe("caregiver notification and 60-second deadline", () => {
  it("records caregiver notification time and a deadline exactly CAREGIVER_ACK_TIMEOUT_MS later", async () => {
    expect(env.CAREGIVER_ACK_TIMEOUT_MS).toBe(60_000);
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    expect(alert.status).toBe("NOTIFIED");
    const row = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(row.currentEscalationTier).toBe("TIER_2_CAREGIVER");
    expect(row.ackDeadlineAt!.getTime() - row.caregiverNotifiedAt!.getTime()).toBe(60_000);
    expect(row.caregiverNotifiedAt!.getTime()).toBeGreaterThanOrEqual(row.receivedAt.getTime());

    const notes = await prisma.notification.findMany({ where: { alertId: alert.id, recipientUserId: h.caregiver.user.id } });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.status).toBe("CREATED"); // in-app row exists; not claimed as "sent"/"delivered"

    await settleDeliveries();
    const sms = await prisma.notificationDelivery.findMany({ where: { alertId: alert.id } });
    expect(sms).toHaveLength(1);
    expect(sms[0]!.status).toBe("SIMULATED"); // mock provider never reports DELIVERED
  });

  it("does not escalate one millisecond before the deadline, and escalates at the deadline", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    const row = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });

    await AlertService.escalateDue(new Date(row.ackDeadlineAt!.getTime() - 1));
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } })).status).toBe("NOTIFIED");

    await AlertService.escalateDue(row.ackDeadlineAt!);
    const after = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(after.status).toBe("ESCALATED");
    expect(after.currentEscalationTier).toBe("TIER_3_TRUSTED_CONTACT");
    expect(after.trustedContactNotifiedAt).not.toBeNull();
    const tcNotes = await prisma.notification.findMany({ where: { alertId: alert.id, recipientUserId: h.contact.user.id } });
    expect(tcNotes.map((n) => n.type)).toContain("EMERGENCY_ESCALATION");
  });

  it("caregiver acknowledgement before the deadline prevents escalation", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    const ack = await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.caregiver.token}`);
    expect(ack.status).toBe(200);
    expect(ack.body.data.status).toBe("ACKNOWLEDGED");

    await AlertService.escalateDue(new Date(Date.now() + 120_000));
    const after = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(after.status).toBe("ACKNOWLEDGED");
    expect(after.trustedContactNotifiedAt).toBeNull();
    expect(await prisma.notification.count({ where: { alertId: alert.id, recipientUserId: h.contact.user.id } })).toBe(0);
  });

  it("acknowledgement racing the timeout worker yields one consistent outcome", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    const row = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });

    const [ackRes] = await Promise.all([
      request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.caregiver.token}`),
      AlertService.escalateDue(row.ackDeadlineAt!),
    ]);
    expect(ackRes.status).toBe(200); // a caregiver ack is always recorded
    const after = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(after.status).toBe("ACKNOWLEDGED");
    const tcCount = await prisma.notification.count({ where: { alertId: alert.id, recipientUserId: h.contact.user.id, type: "EMERGENCY_ESCALATION" } });
    // Either the ack won (no escalation) or escalation won first (exactly one TC notification).
    expect(after.trustedContactNotifiedAt ? tcCount : 0).toBe(tcCount);
    expect(tcCount).toBeLessThanOrEqual(1);
  });

  it("overlapping workers escalate exactly once", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    const deadline = (await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } })).ackDeadlineAt!;
    await Promise.all(Array.from({ length: 6 }, () => AlertService.escalateDue(deadline)));
    expect(await prisma.notification.count({ where: { alertId: alert.id, recipientUserId: h.contact.user.id, type: "EMERGENCY_ESCALATION" } })).toBe(1);
    expect(await prisma.alertTimelineEvent.count({ where: { alertId: alert.id, eventType: "CAREGIVER_UNRESPONSIVE" } })).toBe(1);
    await settleDeliveries();
    expect(await prisma.notificationDelivery.count({ where: { alertId: alert.id, recipientUserId: h.contact.user.id } })).toBe(1);
  });

  it("escalates immediately-due when no caregiver is linked", async () => {
    const h = await makeHousehold();
    await prisma.caregiverRelationship.updateMany({ where: { elderId: h.elder.id }, data: { status: "INACTIVE" } });
    const alert = await sos(h.elderAcc.token);
    const row = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(row.ackDeadlineAt!.getTime()).toBe(row.caregiverNotifiedAt!.getTime());
    await AlertService.escalateDue(new Date());
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } })).status).toBe("ESCALATED");
  });
});

describe("trusted contact acknowledgement, resolution and false positives", () => {
  it("trusted-contact ack records separately and does not resolve; only the caregiver resolves", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    await AlertService.escalateDue(new Date(Date.now() + 61_000));

    const tcAck = await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.contact.token}`);
    expect(tcAck.status).toBe(200);
    const after = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(after.status).toBe("ACKNOWLEDGED");
    expect(after.trustedContactAcknowledgedByUserId).toBe(h.contact.user.id);
    expect(after.acknowledgedAt).toBeNull(); // caregiver ack is a different fact
    expect(after.resolvedAt).toBeNull();

    const tcResolve = await request(app).post(`/api/v1/alerts/${alert.id}/resolve`).set("Authorization", `Bearer ${h.contact.token}`).send({});
    expect(tcResolve.status).toBe(403);

    const again = await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.contact.token}`);
    expect(again.status).toBe(409);

    const resolve = await request(app).post(`/api/v1/alerts/${alert.id}/resolve`).set("Authorization", `Bearer ${h.caregiver.token}`).send({ resolutionNote: "Checked in person." });
    expect(resolve.status).toBe(200);
    expect(resolve.body.data.status).toBe("RESOLVED");

    // Closed alerts cannot be re-closed, re-acknowledged or escalated.
    expect((await request(app).post(`/api/v1/alerts/${alert.id}/resolve`).set("Authorization", `Bearer ${h.caregiver.token}`).send({})).status).toBe(409);
    expect((await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.caregiver.token}`)).status).toBe(409);
    await AlertService.markEmergencyServicesDue(new Date(Date.now() + 3_600_000));
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } })).currentEscalationTier).toBe("TIER_3_TRUSTED_CONTACT");
  });

  it("a caregiver can still acknowledge after a trusted contact acknowledged", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    await AlertService.escalateDue(new Date(Date.now() + 61_000));
    expect((await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.contact.token}`)).status).toBe(200);
    const cg = await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.caregiver.token}`);
    expect(cg.status).toBe(200);
    const after = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(after.acknowledgedByUserId).toBe(h.caregiver.user.id);
    expect(after.trustedContactAcknowledgedByUserId).toBe(h.contact.user.id);
    expect((await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).set("Authorization", `Bearer ${h.caregiver.token}`)).status).toBe(409);
  });

  it("false positive closes the alert with a reason and stops escalation", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    const fp = await request(app).post(`/api/v1/alerts/${alert.id}/false-positive`).set("Authorization", `Bearer ${h.caregiver.token}`).send({ reason: "Pressed by mistake" });
    expect(fp.status).toBe(200);
    expect(fp.body.data.status).toBe("FALSE_POSITIVE");
    await AlertService.escalateDue(new Date(Date.now() + 120_000));
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } })).status).toBe("FALSE_POSITIVE");
  });

  it("records the emergency-services tier honestly when nobody acknowledges", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    await AlertService.escalateDue(new Date(Date.now() + 61_000));
    const marked = await AlertService.markEmergencyServicesDue(new Date(Date.now() + 61_000 + env.TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS + 1000));
    expect(marked).toBeGreaterThanOrEqual(1);
    const ev = await prisma.alertTimelineEvent.findFirstOrThrow({ where: { alertId: alert.id, eventType: "EMERGENCY_SERVICES_DUE" } });
    expect(ev.message).toMatch(/NOT connected to emergency services/);
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } })).status).toBe("ESCALATED"); // still open
  });

  it("repeated SOS while an alert is open attaches to it instead of duplicating", async () => {
    const h = await makeHousehold();
    const [a, b] = await Promise.all([sos(h.elderAcc.token), sos(h.elderAcc.token)]);
    expect(a.id).toBe(b.id);
    expect(await prisma.alert.count({ where: { elderId: h.elder.id, type: "SOS" } })).toBe(1);
  });
});

describe("notification delivery failures and retries", () => {
  it("retries transient failures with backoff, then marks FAILED without losing the alert", async () => {
    let calls = 0;
    const failing: SmsProvider = {
      name: "fake",
      configStatus: () => ({ provider: "fake", state: "configured", problems: [] }),
      async send() {
        calls++;
        return { outcome: "FAILED", retryable: true, error: "operator timeout" };
      },
    };
    setSmsProviderForTests(failing);
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    await sleep(50);

    for (let i = 0; i < 5; i++) {
      await prisma.notificationDelivery.updateMany({ where: { alertId: alert.id, status: "RETRYING" }, data: { nextAttemptAt: new Date(0) } });
      await DeliveryService.processDue();
    }
    const d = await prisma.notificationDelivery.findFirstOrThrow({ where: { alertId: alert.id } });
    expect(d.status).toBe("FAILED");
    expect(d.attempts).toBe(env.NOTIFICATION_MAX_ATTEMPTS);
    expect(calls).toBeGreaterThanOrEqual(env.NOTIFICATION_MAX_ATTEMPTS); // other tests' deliveries may share the worker
    expect(await prisma.alertTimelineEvent.count({ where: { alertId: alert.id, eventType: "DELIVERY_FAILED" } })).toBe(1);

    // The emergency is preserved and escalation still proceeds.
    await AlertService.escalateDue(new Date(Date.now() + 61_000));
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } })).status).toBe("ESCALATED");
  });

  it("records NOT_CONFIGURED (e.g. missing DLT template) instead of pretending to send", async () => {
    setSmsProviderForTests({
      name: "exotel",
      configStatus: () => ({ provider: "exotel", state: "misconfigured", problems: ["dlt"] }),
      async send() {
        return { outcome: "NOT_CONFIGURED", error: "DLT entity/template ID missing for CAREGIVER_ALERT." };
      },
    });
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    await settleDeliveries();
    const d = await prisma.notificationDelivery.findFirstOrThrow({ where: { alertId: alert.id } });
    expect(d.status).toBe("NOT_CONFIGURED");
    expect(d.lastError).toMatch(/DLT/);
  });

  it("marks a recipient without a phone number as FAILED up front", async () => {
    const h = await makeHousehold();
    await prisma.user.update({ where: { id: h.caregiver.user.id }, data: { phone: null } });
    const alert = await sos(h.elderAcc.token);
    const d = await prisma.notificationDelivery.findFirstOrThrow({ where: { alertId: alert.id } });
    expect(d.status).toBe("FAILED");
  });

  it("applies provider delivery reports idempotently and never regresses DELIVERED", async () => {
    setSmsProviderForTests({
      name: "exotel",
      configStatus: () => ({ provider: "exotel", state: "configured", problems: [] }),
      async send() {
        return { outcome: "ACCEPTED", providerMessageId: `sid-${Math.random()}`, providerStatus: "queued", status: "ACCEPTED" };
      },
    });
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    await settleDeliveries();
    const d = await prisma.notificationDelivery.findFirstOrThrow({ where: { alertId: alert.id } });
    expect(d.status).toBe("ACCEPTED");

    const sid = d.providerMessageId!;
    await DeliveryService.applyProviderStatus({ provider: "exotel", providerMessageId: sid, status: "DELIVERED", providerStatus: "sent/DELIVERED_TO_HANDSET" });
    await DeliveryService.applyProviderStatus({ provider: "exotel", providerMessageId: sid, status: "DELIVERED", providerStatus: "sent/DELIVERED_TO_HANDSET" });
    await DeliveryService.applyProviderStatus({ provider: "exotel", providerMessageId: sid, status: "ACCEPTED", providerStatus: "submitted" });
    const after = await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: d.id } });
    expect(after.status).toBe("DELIVERED");
    expect(await prisma.alertTimelineEvent.count({ where: { alertId: alert.id, eventType: "DELIVERY_DELIVERED" } })).toBe(1);
    expect(await DeliveryService.applyProviderStatus({ provider: "exotel", providerMessageId: "unknown", status: "DELIVERED", providerStatus: null })).toBe(false);
  });
});

describe("device fall events and telemetry ordering", () => {
  const sample = (extra: object) => ({ heartRate: 80, spo2: 97, wifiRssi: -60, fallStatus: false, timestamp: new Date().toISOString(), ...extra });

  it("one alert per firmware event sequence; a second genuine fall right away is a new alert", async () => {
    const h = await makeHousehold({ withDevice: true });
    const dev = h.device!;
    await TelemetryService.ingest(dev, sample({ fallStatus: true, fallEventSeq: 1, entryId: 1 }));
    await TelemetryService.ingest(dev, sample({ fallStatus: true, fallEventSeq: 1, entryId: 2 })); // latched flag re-uploaded
    await TelemetryService.ingest(dev, sample({ fallStatus: true, fallEventSeq: 1, entryId: 2 })); // same entry replayed
    expect(await prisma.alert.count({ where: { deviceId: dev.id, type: "FALL" } })).toBe(1);
    await TelemetryService.ingest(dev, sample({ fallStatus: true, fallEventSeq: 2, entryId: 3 }));
    expect(await prisma.alert.count({ where: { deviceId: dev.id, type: "FALL" } })).toBe(2);
    expect(await prisma.telemetryReading.count({ where: { deviceId: dev.id } })).toBe(3);
  });

  it("a reused sequence number after a firmware reset still pages someone (new epoch)", async () => {
    const h = await makeHousehold({ withDevice: true });
    const dev = h.device!;
    const t = Date.now();
    await TelemetryService.ingest(dev, sample({ fallStatus: true, fallEventSeq: 3, entryId: 1, timestamp: new Date(t).toISOString() }));
    const first = await prisma.alert.findFirstOrThrow({ where: { deviceId: dev.id, type: "FALL" } });
    await request(app).post(`/api/v1/alerts/${first.id}/resolve`).set("Authorization", `Bearer ${h.caregiver.token}`).send({});
    // Board re-flashed: its counter restarts at 1.
    await TelemetryService.ingest(dev, sample({ fallStatus: true, fallEventSeq: 1, entryId: 2, timestamp: new Date(t + 1000).toISOString() }));
    const alerts = await prisma.alert.findMany({ where: { deviceId: dev.id, type: "FALL" }, orderBy: { receivedAt: "asc" } });
    expect(alerts).toHaveLength(2);
    expect(alerts[1]!.status).toBe("NOTIFIED");
    expect(alerts[1]!.sourceEventId).toBe("fall-seq:1:1");
  });

  it("legacy firmware: a held flag is one incident; 0→1 again is a new one", async () => {
    const h = await makeHousehold({ withDevice: true });
    const dev = h.device!;
    const t = Date.now();
    await TelemetryService.ingest(dev, sample({ fallStatus: true, entryId: 1, timestamp: new Date(t).toISOString() }));
    await TelemetryService.ingest(dev, sample({ fallStatus: true, entryId: 2, timestamp: new Date(t + 1).toISOString() }));
    await TelemetryService.ingest(dev, sample({ fallStatus: false, entryId: 3, timestamp: new Date(t + 2).toISOString() }));
    await TelemetryService.ingest(dev, sample({ fallStatus: true, entryId: 4, timestamp: new Date(t + 3).toISOString() }));
    expect(await prisma.alert.count({ where: { deviceId: dev.id, type: "FALL" } })).toBe(2);
  });

  it("an older sample never overwrites the latest reading", async () => {
    const h = await makeHousehold({ withDevice: true });
    const dev = h.device!;
    const t = Date.now();
    await TelemetryService.ingest(dev, sample({ heartRate: 90, entryId: 10, timestamp: new Date(t).toISOString() }));
    await TelemetryService.ingest(dev, sample({ heartRate: 60, entryId: 9, timestamp: new Date(t - 20_000).toISOString() }));
    const d = await prisma.device.findUniqueOrThrow({ where: { id: dev.id } });
    expect(d.lastHeartRate).toBe(90);
    expect(d.status).toBe("ACTIVE");
  });

  it("ignores an old fall flag on the very first sync of a channel", async () => {
    const h = await makeHousehold({ withDevice: true });
    await TelemetryService.ingest(h.device!, sample({ fallStatus: true, entryId: 50, timestamp: new Date(Date.now() - 3_600_000).toISOString() }), { firstSync: true });
    expect(await prisma.alert.count({ where: { deviceId: h.device!.id } })).toBe(0);
  });
});
