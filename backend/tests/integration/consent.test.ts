import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { io as ioClient, type Socket } from "socket.io-client";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { initRealtime, emitTelemetry, emitAlertEvent } from "../../src/realtime/socket";
import { makeHousehold, makeUser, sleep } from "./helpers";

/**
 * Consent and relationship enforcement across REST and Socket.IO, plus
 * medication-dose ownership and report side effects.
 */
const app = createApp();

describe("trusted contact REST visibility", () => {
  it("hides non-critical alerts and strips sensor snapshots without HEART_RATE consent", async () => {
    const h = await makeHousehold({ vitalsConsent: false });
    const warning = await prisma.alert.create({ data: { elderId: h.elder.id, type: "DEVICE_OFFLINE", severity: "WARNING", status: "NOTIFIED" } });
    const emergency = await prisma.alert.create({
      data: { elderId: h.elder.id, type: "FALL", severity: "EMERGENCY", status: "ESCALATED", currentEscalationTier: "TIER_3_TRUSTED_CONTACT", sensorSnapshot: { heartRate: 120 } },
    });
    // Handled by the caregiver within the window: never escalated, so never shown to the contact.
    const handled = await prisma.alert.create({
      data: { elderId: h.elder.id, type: "FALL", severity: "EMERGENCY", status: "ACKNOWLEDGED", currentEscalationTier: "TIER_2_CAREGIVER", acknowledgedAt: new Date() },
    });
    expect((await request(app).get(`/api/v1/alerts/${handled.id}`).set("Authorization", `Bearer ${h.contact.token}`)).status).toBe(404);

    expect((await request(app).get(`/api/v1/alerts/${warning.id}`).set("Authorization", `Bearer ${h.contact.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/alerts/${warning.id}/timeline`).set("Authorization", `Bearer ${h.contact.token}`)).status).toBe(404);

    const em = await request(app).get(`/api/v1/alerts/${emergency.id}`).set("Authorization", `Bearer ${h.contact.token}`);
    expect(em.status).toBe(200);
    expect(em.body.data.sensorSnapshot).toBeUndefined();

    const list = await request(app).get("/api/v1/alerts").set("Authorization", `Bearer ${h.contact.token}`);
    expect(list.body.data.map((a: { id: string }) => a.id)).toEqual([emergency.id]);
    expect(list.body.data[0].sensorSnapshot).toBeUndefined();

    // Caregiver sees everything.
    const cg = await request(app).get(`/api/v1/alerts/${emergency.id}`).set("Authorization", `Bearer ${h.caregiver.token}`);
    expect(cg.body.data.sensorSnapshot).toEqual({ heartRate: 120 });

    // Vitals endpoint is consent-gated.
    expect((await request(app).get(`/api/v1/elders/${h.elder.id}/vitals/latest`).set("Authorization", `Bearer ${h.contact.token}`)).status).toBe(403);
  });

  it("never returns clinical elder fields or snapshots to a trusted contact on any alert-bearing endpoint", async () => {
    const h = await makeHousehold({ vitalsConsent: false });
    await prisma.elder.update({ where: { id: h.elder.id }, data: { medicalHistory: "SECRET-HISTORY", careNotes: "SECRET-NOTES", address: "SECRET-ADDRESS" } });
    const a = await prisma.alert.create({
      data: { elderId: h.elder.id, type: "FALL", severity: "EMERGENCY", status: "ESCALATED", currentEscalationTier: "TIER_3_TRUSTED_CONTACT", sensorSnapshot: { heartRate: 131 }, riskInfo: { r: 1 } },
    });
    const auth = { Authorization: `Bearer ${h.contact.token}` };
    const bodies = [
      (await request(app).get("/api/v1/alerts").set(auth)).body,
      (await request(app).get(`/api/v1/alerts/${a.id}`).set(auth)).body,
      (await request(app).get(`/api/v1/alerts/${a.id}/timeline`).set(auth)).body,
      (await request(app).get(`/api/v1/elders/${h.elder.id}/emergency`).set(auth)).body,
      (await request(app).get("/api/v1/trusted-contact/dashboard").set(auth)).body,
      (await request(app).get(`/api/v1/elders/${h.elder.id}`).set(auth)).body,
      (await request(app).post(`/api/v1/alerts/${a.id}/acknowledge`).set(auth)).body,
    ];
    for (const body of bodies) {
      expect(body.success).toBe(true);
      const text = JSON.stringify(body);
      for (const forbidden of ["SECRET-HISTORY", "SECRET-NOTES", "sensorSnapshot", "riskInfo", "medicalHistory", "careNotes"]) {
        expect(text).not.toContain(forbidden);
      }
    }
  });

  it("rejects consent grants for someone who is not this elder's trusted contact", async () => {
    const h = await makeHousehold();
    const stranger = await makeUser("TRUSTED_CONTACT", "stranger");
    const res = await request(app)
      .patch(`/api/v1/elders/${h.elder.id}/access`)
      .set("Authorization", `Bearer ${h.caregiver.token}`)
      .send({ granteeUserId: stranger.user.id, updates: [{ category: "HEART_RATE", isGranted: true }] });
    expect(res.status).toBe(400);
  });

  it("exposes the contact's user id so the consent UI grants to the right grantee", async () => {
    const h = await makeHousehold();
    const list = await request(app).get(`/api/v1/elders/${h.elder.id}/trusted-contacts`).set("Authorization", `Bearer ${h.caregiver.token}`);
    expect(list.body.data[0].userId).toBe(h.contact.user.id);
    const grant = await request(app)
      .patch(`/api/v1/elders/${h.elder.id}/access`)
      .set("Authorization", `Bearer ${h.caregiver.token}`)
      .send({ granteeUserId: list.body.data[0].userId, updates: [{ category: "MEDICATION", isGranted: true }] });
    expect(grant.status).toBe(200);
    // The relationship id is not a valid grantee.
    const wrong = await request(app)
      .patch(`/api/v1/elders/${h.elder.id}/access`)
      .set("Authorization", `Bearer ${h.caregiver.token}`)
      .send({ granteeUserId: list.body.data[0].id, updates: [{ category: "MEDICATION", isGranted: true }] });
    expect(wrong.status).toBe(400);
  });

  it("admins cannot read elder clinical data", async () => {
    const h = await makeHousehold();
    const admin = await makeUser("ADMIN", "admin");
    expect((await request(app).get(`/api/v1/elders/${h.elder.id}`).set("Authorization", `Bearer ${admin.token}`)).status).toBe(403);
    expect((await request(app).get("/api/v1/alerts").set("Authorization", `Bearer ${admin.token}`)).status).toBe(403);
    expect((await request(app).get(`/api/v1/elders/${h.elder.id}/reports`).set("Authorization", `Bearer ${admin.token}`)).status).toBe(403);
  });
});

describe("admin operations (no clinical access)", () => {
  it("manages relationships and devices but never sees clinical data", async () => {
    const h = await makeHousehold();
    const admin = await makeUser("ADMIN", "admin-ops");
    const extraCaregiver = await makeUser("CAREGIVER", "cg2");
    const auth = { Authorization: `Bearer ${admin.token}` };
    await prisma.elder.update({ where: { id: h.elder.id }, data: { medicalHistory: "ADMIN-MUST-NOT-SEE" } });

    const rels = await request(app).get("/api/v1/admin/relationships").set(auth);
    expect(rels.status).toBe(200);
    expect(JSON.stringify(rels.body)).not.toContain("ADMIN-MUST-NOT-SEE");
    const elders = await request(app).get("/api/v1/admin/elders").set(auth);
    expect(JSON.stringify(elders.body)).not.toContain("ADMIN-MUST-NOT-SEE");

    const link = await request(app).post("/api/v1/admin/relationships/caregiver").set(auth).send({ caregiverUserId: extraCaregiver.user.id, elderId: h.elder.id });
    expect(link.status).toBe(201);
    // Admins cannot link themselves as caregivers.
    expect((await request(app).post("/api/v1/admin/relationships/caregiver").set(auth).send({ caregiverUserId: admin.user.id, elderId: h.elder.id })).status).toBe(400);

    const tcRel = await prisma.trustedContactRelationship.findFirstOrThrow({ where: { elderId: h.elder.id } });
    expect((await request(app).patch(`/api/v1/admin/relationships/TRUSTED_CONTACT/${tcRel.id}`).set(auth).send({ status: "INACTIVE" })).status).toBe(200);
    expect((await request(app).patch(`/api/v1/admin/relationships/TRUSTED_CONTACT/${tcRel.id}`).set(auth).send({ status: "ACTIVE" })).status).toBe(403);

    const dev = await request(app).post("/api/v1/admin/devices").set(auth).send({ deviceIdentifier: `ADM-${Date.now()}` });
    expect(dev.status).toBe(201);
    const assign = await request(app).post(`/api/v1/admin/devices/${dev.body.data.id}/assign`).set(auth).send({ elderId: h.elder.id, channelId: "123456" });
    expect(assign.status).toBe(200);
    expect(assign.body.data.elderId).toBe(h.elder.id);
    expect((await request(app).post(`/api/v1/admin/devices/${dev.body.data.id}/unassign`).set(auth)).status).toBe(200);

    // Still no clinical endpoints for admins.
    expect((await request(app).get(`/api/v1/elders/${h.elder.id}/vitals/latest`).set(auth)).status).toBe(403);
  });
});

describe("reports", () => {
  it("listing never creates records; detail access matches list consent", async () => {
    const h = await makeHousehold({ vitalsConsent: false });
    const before = await prisma.report.count({ where: { elderId: h.elder.id } });
    const list = await request(app).get(`/api/v1/elders/${h.elder.id}/reports`).set("Authorization", `Bearer ${h.caregiver.token}`);
    expect(list.status).toBe(200);
    expect(await prisma.report.count({ where: { elderId: h.elder.id } })).toBe(before);

    const gen = await request(app)
      .post(`/api/v1/elders/${h.elder.id}/reports`)
      .set("Authorization", `Bearer ${h.caregiver.token}`)
      .send({ type: "HEART_RATE_TREND" });
    expect(gen.status).toBe(201);
    expect(gen.body.data.data.empty).toBe(true); // explicit empty state, no fabricated values

    // Same period again → same row (idempotent upsert), not a duplicate.
    const again = await request(app)
      .post(`/api/v1/elders/${h.elder.id}/reports`)
      .set("Authorization", `Bearer ${h.caregiver.token}`)
      .send({ type: "HEART_RATE_TREND", from: gen.body.data.periodStart, to: gen.body.data.periodEnd });
    expect(again.body.data.id).toBe(gen.body.data.id);

    // Trusted contact without HEART_RATE consent: not in list, detail forbidden, generation forbidden.
    const tcList = await request(app).get(`/api/v1/elders/${h.elder.id}/reports`).set("Authorization", `Bearer ${h.contact.token}`);
    expect(tcList.body.data.find((r: { id: string }) => r.id === gen.body.data.id)).toBeUndefined();
    expect((await request(app).get(`/api/v1/reports/${gen.body.data.id}`).set("Authorization", `Bearer ${h.contact.token}`)).status).toBe(403);
    expect(
      (await request(app).post(`/api/v1/elders/${h.elder.id}/reports`).set("Authorization", `Bearer ${h.contact.token}`).send({ type: "SPO2_TREND" })).status,
    ).toBe(403);

    // Alert history is visible to the trusted contact and contains no sensor snapshots.
    await prisma.alert.create({ data: { elderId: h.elder.id, type: "FALL", severity: "EMERGENCY", status: "RESOLVED", sensorSnapshot: { heartRate: 130 } } });
    const hist = await request(app).post(`/api/v1/elders/${h.elder.id}/reports`).set("Authorization", `Bearer ${h.contact.token}`).send({ type: "ALERT_HISTORY" });
    expect(hist.status).toBe(201);
    expect(JSON.stringify(hist.body.data.data)).not.toContain("sensorSnapshot");
  });
});

describe("medication dose ownership", () => {
  it("rejects confirming a dose that belongs to another medication, future doses, and double confirmation", async () => {
    const h = await makeHousehold();
    const mk = async (name: string) =>
      (
        await request(app)
          .post(`/api/v1/elders/${h.elder.id}/medications`)
          .set("Authorization", `Bearer ${h.caregiver.token}`)
          .send({ name, dosage: "1 tab", scheduleTimes: ["08:00"] })
      ).body.data.id as string;
    const medA = await mk("A");
    const medB = await mk("B");
    const doseB = await prisma.medicationDose.create({ data: { medicationId: medB, scheduledFor: new Date(Date.now() - 60_000), status: "DUE" } });

    const cross = await request(app).post(`/api/v1/medications/${medA}/confirm`).set("Authorization", `Bearer ${h.elderAcc.token}`).send({ doseId: doseB.id });
    expect(cross.status).toBe(404);

    const future = await prisma.medicationDose.create({ data: { medicationId: medA, scheduledFor: new Date(Date.now() + 6 * 3600_000), status: "UPCOMING" } });
    expect((await request(app).post(`/api/v1/medications/${medA}/confirm`).set("Authorization", `Bearer ${h.elderAcc.token}`).send({ doseId: future.id })).status).toBe(409);

    const ok = await request(app).post(`/api/v1/medications/${medB}/confirm`).set("Authorization", `Bearer ${h.elderAcc.token}`).send({ doseId: doseB.id });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe("TAKEN");
    expect((await request(app).post(`/api/v1/medications/${medB}/confirm`).set("Authorization", `Bearer ${h.elderAcc.token}`).send({ doseId: doseB.id })).status).toBe(409);

    // Trusted contacts can never confirm doses.
    expect((await request(app).post(`/api/v1/medications/${medB}/confirm`).set("Authorization", `Bearer ${h.contact.token}`).send({})).status).toBe(403);
  });
});

describe("realtime consent enforcement", () => {
  let server: Server;
  let url: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    server = createServer(app);
    initRealtime(server);
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    await new Promise<void>((r) => server.close(() => r()));
    await prisma.$disconnect();
  });

  async function connect(token: string) {
    const s = ioClient(url, { auth: { token }, transports: ["websocket"], forceNew: true });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.on("connect", () => resolve());
      s.on("connect_error", reject);
    });
    await sleep(150); // allow room joins to complete
    return s;
  }

  function collect(s: Socket, event: string) {
    const got: unknown[] = [];
    s.on(event, (p) => got.push(p));
    return got;
  }

  it("delivers telemetry to trusted contacts only while HEART_RATE consent is granted, and revokes immediately", async () => {
    const h = await makeHousehold({ vitalsConsent: false });
    const tc = await connect(h.contact.token);
    const cg = await connect(h.caregiver.token);
    const tcGot = collect(tc, "telemetry.updated");
    const cgGot = collect(cg, "telemetry.updated");

    emitTelemetry(h.elder.id, { heartRate: 80 });
    await sleep(150);
    expect(cgGot).toHaveLength(1);
    expect(tcGot).toHaveLength(0);

    const grant = await request(app)
      .patch(`/api/v1/elders/${h.elder.id}/access`)
      .set("Authorization", `Bearer ${h.elderAcc.token}`)
      .send({ granteeUserId: h.contact.user.id, updates: [{ category: "HEART_RATE", isGranted: true }] });
    expect(grant.status).toBe(200);
    emitTelemetry(h.elder.id, { heartRate: 81 });
    await sleep(150);
    expect(tcGot).toHaveLength(1);

    await request(app)
      .patch(`/api/v1/elders/${h.elder.id}/access`)
      .set("Authorization", `Bearer ${h.elderAcc.token}`)
      .send({ granteeUserId: h.contact.user.id, updates: [{ category: "HEART_RATE", isGranted: false }] });
    emitTelemetry(h.elder.id, { heartRate: 82 });
    await sleep(150);
    expect(tcGot).toHaveLength(1); // no event after revocation, without reconnecting
  });

  it("sends trusted contacts only sanitized CRITICAL/EMERGENCY alert events, and nothing after removal", async () => {
    const h = await makeHousehold({ vitalsConsent: false });
    const tc = await connect(h.contact.token);
    const got = collect(tc, "alert.created") as Record<string, unknown>[];

    emitAlertEvent(h.elder.id, "alert.created", { id: "w", severity: "WARNING", currentEscalationTier: "TIER_3_TRUSTED_CONTACT", sensorSnapshot: { x: 1 } });
    emitAlertEvent(h.elder.id, "alert.created", { id: "c", severity: "EMERGENCY", currentEscalationTier: "TIER_2_CAREGIVER" });
    emitAlertEvent(h.elder.id, "alert.created", { id: "e", severity: "EMERGENCY", currentEscalationTier: "TIER_3_TRUSTED_CONTACT", sensorSnapshot: { heartRate: 130 } });
    await sleep(150);
    expect(got.map((a) => a.id)).toEqual(["e"]);
    expect(got[0]!.sensorSnapshot).toBeUndefined();

    const rel = await prisma.trustedContactRelationship.findFirstOrThrow({ where: { elderId: h.elder.id, contactUserId: h.contact.user.id } });
    const del = await request(app).delete(`/api/v1/trusted-contacts/${rel.id}`).set("Authorization", `Bearer ${h.caregiver.token}`);
    expect(del.status).toBe(200);
    emitAlertEvent(h.elder.id, "alert.created", { id: "e2", severity: "EMERGENCY", currentEscalationTier: "TIER_3_TRUSTED_CONTACT" });
    await sleep(150);
    expect(got.map((a) => a.id)).toEqual(["e"]);
  });

  it("rejects unauthenticated sockets", async () => {
    const s = ioClient(url, { auth: {}, transports: ["websocket"], forceNew: true });
    sockets.push(s);
    const err = await new Promise<Error>((resolve) => s.on("connect_error", resolve));
    expect(err.message).toMatch(/Authentication required/);
  });
});
