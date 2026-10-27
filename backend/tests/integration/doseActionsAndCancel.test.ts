import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { AlertService } from "../../src/services/alert.service";
import { MISSED_GRACE_MS, refreshDoseStatuses } from "../../src/services/medication.service";
import { makeHousehold, makeUser, sleep } from "./helpers";

/** Dose skip/snooze and the elder's "I'm OK" cancel, against a real database. */
const app = createApp();

afterAll(async () => {
  await sleep(100);
  await prisma.$disconnect();
});

async function householdWithDueDose(minutesAgo = 5) {
  const h = await makeHousehold();
  const medication = await prisma.medication.create({
    data: { elderId: h.elder.id, name: "Amlodipine", dosage: "5 mg", scheduleTimes: ["08:00"], createdByUserId: h.caregiver.user.id },
  });
  const dose = await prisma.medicationDose.create({
    data: { medicationId: medication.id, scheduledFor: new Date(Date.now() - minutesAgo * 60_000), status: "DUE" },
  });
  return { ...h, medication, dose };
}

describe("dose skip", () => {
  it("lets the elder skip a due dose, and a skipped dose never becomes missed", async () => {
    const h = await householdWithDueDose();
    const res = await request(app)
      .post(`/api/v1/medications/${h.medication.id}/skip`)
      .set("Authorization", `Bearer ${h.elderAcc.token}`)
      .send({ doseId: h.dose.id });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("SKIPPED");

    await refreshDoseStatuses(new Date(Date.now() + MISSED_GRACE_MS + 60_000));
    expect((await prisma.medicationDose.findUniqueOrThrow({ where: { id: h.dose.id } })).status).toBe("SKIPPED");
    expect(await prisma.alert.count({ where: { elderId: h.elder.id, type: "MEDICATION_MISSED" } })).toBe(0);
  });

  it("refuses to skip a dose twice or a dose that is not due yet", async () => {
    const h = await householdWithDueDose();
    const send = (doseId: string) =>
      request(app).post(`/api/v1/medications/${h.medication.id}/skip`).set("Authorization", `Bearer ${h.elderAcc.token}`).send({ doseId });
    expect((await send(h.dose.id)).status).toBe(200);
    expect((await send(h.dose.id)).status).toBe(409);

    const future = await prisma.medicationDose.create({
      data: { medicationId: h.medication.id, scheduledFor: new Date(Date.now() + 3 * 60 * 60_000), status: "UPCOMING" },
    });
    expect((await send(future.id)).status).toBe(409);
  });

  it("denies a trusted contact", async () => {
    const h = await householdWithDueDose();
    const res = await request(app)
      .post(`/api/v1/medications/${h.medication.id}/skip`)
      .set("Authorization", `Bearer ${h.contact.token}`)
      .send({ doseId: h.dose.id });
    expect(res.status).toBe(403);
  });
});

describe("dose snooze", () => {
  it("never moves the missed deadline", async () => {
    const h = await householdWithDueDose(50);
    const res = await request(app)
      .post(`/api/v1/medications/${h.medication.id}/snooze`)
      .set("Authorization", `Bearer ${h.elderAcc.token}`)
      .send({ doseId: h.dose.id, minutes: 30 });
    expect(res.status).toBe(200);
    // Capped at the missed deadline (scheduled + 1 h), i.e. ~10 minutes from now, not 30.
    expect(new Date(res.body.data.snoozedUntil).getTime()).toBeLessThanOrEqual(h.dose.scheduledFor.getTime() + MISSED_GRACE_MS);
  });

  it("holds the reminder and reminds again once the snooze elapses", async () => {
    const h = await householdWithDueDose(5);
    const res = await request(app)
      .post(`/api/v1/medications/${h.medication.id}/snooze`)
      .set("Authorization", `Bearer ${h.elderAcc.token}`)
      .send({ doseId: h.dose.id, minutes: 10 });
    expect(res.status).toBe(200);
    const until = new Date(res.body.data.snoozedUntil).getTime();

    const before = await prisma.notification.count({ where: { recipientUserId: h.elderAcc.user.id, type: "MEDICATION_REMINDER" } });
    await refreshDoseStatuses(new Date(until + 1));
    const after = await prisma.notification.count({ where: { recipientUserId: h.elderAcc.user.id, type: "MEDICATION_REMINDER" } });
    expect(after).toBe(before + 1);
    expect((await prisma.medicationDose.findUniqueOrThrow({ where: { id: h.dose.id } })).snoozedUntil).toBeNull();
  });

  it("rejects an out-of-range snooze", async () => {
    const h = await householdWithDueDose();
    const res = await request(app)
      .post(`/api/v1/medications/${h.medication.id}/snooze`)
      .set("Authorization", `Bearer ${h.elderAcc.token}`)
      .send({ doseId: h.dose.id, minutes: 120 });
    expect(res.status).toBe(400);
  });
});

describe("elder cancels a fall or SOS (\"I'm OK\")", () => {
  async function sos(token: string) {
    const res = await request(app).post("/api/v1/emergencies/sos").set("Authorization", `Bearer ${token}`).send({});
    expect(res.status).toBe(201);
    return res.body.data as { id: string };
  }

  it("cancels the alert, stops escalation and tells the caregiver to stand down", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    const res = await request(app).post(`/api/v1/alerts/${alert.id}/cancel`).set("Authorization", `Bearer ${h.elderAcc.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("CANCELLED");

    await AlertService.escalateDue(new Date(Date.now() + 10 * 60_000));
    const row = await prisma.alert.findUniqueOrThrow({ where: { id: alert.id } });
    expect(row.status).toBe("CANCELLED");
    expect(row.trustedContactNotifiedAt).toBeNull();

    const standDown = await prisma.notification.findMany({ where: { alertId: alert.id, recipientUserId: h.caregiver.user.id, severity: "INFORMATIONAL" } });
    expect(standDown).toHaveLength(1);

    const again = await request(app).post(`/api/v1/alerts/${alert.id}/cancel`).set("Authorization", `Bearer ${h.elderAcc.token}`);
    expect(again.status).toBe(409);
  });

  it("only the elder themselves may cancel", async () => {
    const h = await makeHousehold();
    const alert = await sos(h.elderAcc.token);
    const outsider = await makeUser("ELDER", "other-elder");
    for (const token of [h.caregiver.token, h.contact.token, outsider.token]) {
      const res = await request(app).post(`/api/v1/alerts/${alert.id}/cancel`).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(403);
    }
  });

  it("does not let the elder cancel other alert types", async () => {
    const h = await makeHousehold();
    const alert = await AlertService.createAlert({ elderId: h.elder.id, type: "HEALTH_ANOMALY", severity: "WARNING", timelineNote: "test" });
    const res = await request(app).post(`/api/v1/alerts/${alert.id}/cancel`).set("Authorization", `Bearer ${h.elderAcc.token}`);
    expect(res.status).toBe(403);
  });
});
