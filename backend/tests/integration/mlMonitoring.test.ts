import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { runDailySummaries, runWeeklyDrift } from "../../src/services/mlMonitoring.service";
import { makeHousehold, makeUser } from "./helpers";

const app = createApp();

describe("detector monitoring (admin)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("summarises band data, writes a drift report, scores labels, and never creates an alert", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("service off"); });
    const h = await makeHousehold({ withDevice: true });
    const base = Date.now() - 2 * 3_600_000;
    // 90 minutes: first 45 with poor quality, last 45 clean and still
    await prisma.telemetryReading.createMany({
      data: Array.from({ length: 270 }, (_, i) => ({
        deviceId: h.device!.id, elderId: h.elder.id, heartRate: 66, spo2: 96, recordedAt: new Date(base + i * 20_000), simulated: false,
        accelDynG: 0.005, signalQuality: i < 135 ? 50 : 92, offWrist: false,
      })),
    });
    await prisma.mlDetection.create({ data: { elderId: h.elder.id, kind: "personal", channel: "hr", tier: "flag", rule: "gru", firedAt: new Date(base + 3_600_000) } });
    const admin = await makeUser("ADMIN", "admin");
    await request(app).post("/api/v1/admin/ml-monitoring/labels").set("Authorization", `Bearer ${admin.token}`)
      .send({ elderId: h.elder.id, type: "hypoxemia_sustained", channel: "spo2", start: new Date(base).toISOString(), end: new Date(base + 1_800_000).toISOString(), source: "reference oximeter" })
      .expect(201);

    expect(await runDailySummaries()).toBeGreaterThanOrEqual(1);
    const s = await prisma.deviceDailySummary.findMany({ where: { deviceId: h.device!.id } });
    const total = s.reduce((a, d) => a + d.minutesWithData, 0);
    expect(total).toBeGreaterThanOrEqual(89);
    expect(s.reduce((a, d) => a + d.usableStillWindows, 0)).toBeGreaterThanOrEqual(2);

    const r = await runWeeklyDrift();
    expect(r.inputPsi.hr!.n).toBeGreaterThanOrEqual(270);
    expect(r.labelledEvents).toBe(1);
    expect(r.missedEvents).toBe(1); // the only finding is on HR, the label is SpO2
    expect(r.falseAlertsPerPersonDay).toBeGreaterThan(0);

    const res = await request(app).get("/api/v1/admin/ml-monitoring").set("Authorization", `Bearer ${admin.token}`).expect(200);
    const band = res.body.data.bands.find((b: { deviceId: string }) => b.deviceId === h.device!.id);
    expect(band.days.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data.driftReports.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(res.body)).not.toMatch(/"score"/);

    expect(await prisma.alert.count({ where: { elderId: h.elder.id } })).toBe(0);
  });

  it("is admin-only", async () => {
    const h = await makeHousehold();
    await request(app).get("/api/v1/admin/ml-monitoring").set("Authorization", `Bearer ${h.caregiver.token}`).expect(403);
  });
});
