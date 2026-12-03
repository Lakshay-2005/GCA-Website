import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { DetectorService, UNAVAILABLE, runDetectorOnce } from "../../src/services/detector.service";
import type { MlAssessResponse, MlAssessRequest } from "../../src/integrations/ml/ml.client";
import { makeHousehold } from "./helpers";

const app = createApp();
const get = (elderId: string, token: string) => request(app).get(`/api/v1/elders/${elderId}/detector`).set("Authorization", `Bearer ${token}`);

const FAKE: MlAssessResponse = {
  model: "test",
  state: "ready",
  message: "Personal detector is running.",
  daysOfData: 20,
  calibrationDays: 14,
  personal: { flags: [{ channel: "spo2", windowEnd: "2026-12-03T10:15:00Z", issuedAt: "2026-12-03T10:20:00Z", historical: false }], latestAboveThreshold: { spo2: true } },
  safety: [{ rule: "spo2_caution_scale1", tier: "caution", channel: "spo2", firedAt: "2026-12-03T09:00:00Z", value: 93 }],
  sensor: { latestStatus: "ok", notifications: [{ kind: "check_fit", notifiedAt: "2026-12-03T08:00:00Z" }] },
};

/** `n` real extended readings, one every 20 s, ending an hour ago; plus decoys that must not be sent. */
async function seed(h: Awaited<ReturnType<typeof makeHousehold>>, n: number) {
  const base = Date.now() - 3_600_000;
  const row = (i: number, over: object = {}) => ({
    deviceId: h.device!.id, elderId: h.elder.id, heartRate: 70, spo2: 96, recordedAt: new Date(base + i * 20_000), simulated: false,
    accelDynG: 0.05, signalQuality: 90, offWrist: false, ...over,
  });
  await prisma.telemetryReading.createMany({
    data: [
      ...Array.from({ length: n }, (_, i) => row(i)),
      ...Array.from({ length: 10 }, (_, i) => row(n + i, { simulated: true })),
      ...Array.from({ length: 10 }, (_, i) => row(n + 10 + i, { accelDynG: null, signalQuality: null, offWrist: null })), // old firmware
    ],
  });
}

describe("detector (shadow mode)", () => {
  let sent: MlAssessRequest | null;
  beforeEach(() => {
    sent = null;
    vi.stubGlobal("fetch", async (_url: string, init: { body: string; headers: Record<string, string> }) => {
      expect(init.headers.authorization).toBe("Bearer test-ml-token-0123456789");
      sent = JSON.parse(init.body);
      return new Response(JSON.stringify(FAKE), { status: 200 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends only real extended readings as 1-minute rows in the elder's time zone, and stores the result", async () => {
    const h = await makeHousehold({ withDevice: true });
    await seed(h, 90); // 30 minutes of data
    expect(await DetectorService.eligibleElders()).toContain(h.elder.id);
    expect(await DetectorService.runForElder(h.elder.id)).toBe("ok");
    expect(sent!.utcOffsetMinutes).toBe(330);
    expect(sent!.ts.length).toBeGreaterThanOrEqual(30);
    expect(sent!.ts.length).toBeLessThanOrEqual(32); // 90 readings x 20 s span 30-31 minutes; decoys excluded
    expect(sent!.ts.every((t, i, a) => i === 0 || t > a[i - 1]!)).toBe(true);
    expect(sent!.hr.every((v) => v === 70)).toBe(true);
    expect(sent!.spo2Scale).toBe(1);

    const stored = await prisma.mlAssessment.findUnique({ where: { elderId: h.elder.id } });
    expect(stored?.state).toBe("ready");
    expect(await prisma.mlDetection.count({ where: { elderId: h.elder.id } })).toBe(3);
    // Re-running does not duplicate the shadow log.
    await DetectorService.runForElder(h.elder.id);
    expect(await prisma.mlDetection.count({ where: { elderId: h.elder.id } })).toBe(3);
  });

  it("never creates an alert, whatever the detector finds", async () => {
    const h = await makeHousehold({ withDevice: true });
    await seed(h, 90);
    await DetectorService.runForElder(h.elder.id);
    expect(await prisma.alert.count({ where: { elderId: h.elder.id } })).toBe(0);
  });

  it("skips elders without enough extended readings and records an error when the service fails", async () => {
    const h = await makeHousehold({ withDevice: true });
    await seed(h, 5);
    expect(await DetectorService.runForElder(h.elder.id)).toBe("skipped");
    await seed(h, 90);
    vi.stubGlobal("fetch", async () => new Response("boom", { status: 500 }));
    expect(await DetectorService.runForElder(h.elder.id)).toBe("error");
    expect((await prisma.mlAssessment.findUnique({ where: { elderId: h.elder.id } }))?.state).toBe("error");
  });

  it("when the service is down, logs, skips and marks the elder 'unavailable' (never 'normal')", async () => {
    const h = await makeHousehold({ withDevice: true });
    await seed(h, 90);
    let assessCalls = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).endsWith("/v1/assess")) assessCalls++;
      throw new Error("ECONNREFUSED");
    });
    await runDetectorOnce();
    expect(assessCalls).toBe(0);
    const a = await prisma.mlAssessment.findUnique({ where: { elderId: h.elder.id } });
    expect(a).toMatchObject({ state: "unavailable", error: UNAVAILABLE });
    expect(await prisma.alert.count({ where: { elderId: h.elder.id } })).toBe(0);
  });

  it("is visible to caregivers only", async () => {
    const h = await makeHousehold({ withDevice: true, vitalsConsent: true });
    await seed(h, 90);
    await DetectorService.runForElder(h.elder.id);
    const ok = await get(h.elder.id, h.caregiver.token);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ configured: true, shadowMode: true, assessment: { state: "ready" } });
    expect(ok.body.data.band.extendedReadings7d).toBe(90);
    expect(ok.body.data.detections).toHaveLength(3);
    expect((await get(h.elder.id, h.elderAcc.token)).status).toBe(403);
    expect((await get(h.elder.id, h.contact.token)).status).toBe(403);
    expect((await request(app).get(`/api/v1/elders/${h.elder.id}/detector`)).status).toBe(401);
  });
});
