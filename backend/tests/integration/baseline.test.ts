import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { BaselineService } from "../../src/services/baseline.service";
import { makeHousehold } from "./helpers";

const app = createApp();
const get = (elderId: string, token: string) => request(app).get(`/api/v1/elders/${elderId}/baseline`).set("Authorization", `Bearer ${token}`);

/** One reading every 3 minutes for `days` full days before today, plus the last 90 minutes. */
async function seedReadings(h: Awaited<ReturnType<typeof makeHousehold>>, days: number, simulated: boolean) {
  const now = Date.now();
  const startOfToday = Math.floor(now / 86_400_000) * 86_400_000;
  const rows: { deviceId: string; elderId: string; heartRate: number; spo2: number; recordedAt: Date; simulated: boolean }[] = [];
  const push = (t: number) =>
    rows.push({ deviceId: h.device!.id, elderId: h.elder.id, heartRate: 70 + (Math.floor(t / 180_000) % 5) - 2, spo2: 96, recordedAt: new Date(t), simulated });
  for (let t = startOfToday - days * 86_400_000; t < startOfToday; t += 180_000) push(t);
  for (let t = now - 90 * 60_000; t < now; t += 180_000) push(t);
  await prisma.telemetryReading.createMany({ data: rows });
}

describe("GET /elders/:id/baseline", () => {
  beforeEach(() => BaselineService.clearCache());

  it("reports collecting with zero days when there is no real data, and ignores simulated readings", async () => {
    const h = await makeHousehold({ withDevice: true });
    await seedReadings(h, 15, true);
    const res = await get(h.elder.id, h.caregiver.token);
    expect(res.status).toBe(200);
    expect(res.body.data.state).toBe("collecting");
    expect(res.body.data.qualifiedDays).toBe(0);
  });

  it("becomes ready from real readings (database windowing works end to end)", async () => {
    const h = await makeHousehold({ withDevice: true });
    await seedReadings(h, 15, false);
    const res = await get(h.elder.id, h.elderAcc.token);
    expect(res.status).toBe(200);
    expect(res.body.data.state).toBe("ready");
    expect(res.body.data.qualifiedDays).toBeGreaterThanOrEqual(14);
    expect(res.body.data.baseline.night.heartRate.median).toBeCloseTo(70, 0);
  });

  it("follows the vitals consent rule for trusted contacts", async () => {
    const denied = await makeHousehold({ vitalsConsent: false });
    expect((await get(denied.elder.id, denied.contact.token)).status).toBe(403);
    const granted = await makeHousehold({ vitalsConsent: true });
    expect((await get(granted.elder.id, granted.contact.token)).status).toBe(200);
  });

  it("requires authentication", async () => {
    const h = await makeHousehold();
    expect((await request(app).get(`/api/v1/elders/${h.elder.id}/baseline`)).status).toBe(401);
  });
});
