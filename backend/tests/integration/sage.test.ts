import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { makeHousehold } from "./helpers";
import { sendSageScheduled } from "../../src/jobs/sage.job";

vi.mock("../../src/integrations/sage/sage.config", () => ({
  sageConfig: { SAGE_ENABLED: "true", SMALLEST_API_KEY: "test", GEMINI_API_KEY: "test", SAGE_DAILY_TURN_LIMIT: 100 },
  requireSageConfig: vi.fn(),
}));
vi.mock("../../src/integrations/sage/sage.providers", async original => ({
  ...await original<typeof import("../../src/integrations/sage/sage.providers")>(),
  planTurn: vi.fn(), synthesise: vi.fn(async () => Buffer.from("test-audio")),
}));
import { planTurn } from "../../src/integrations/sage/sage.providers";
const app = createApp();
const path = "/api/v1/voice/sage";
const mockPlan = (action: string, extra = {}) => ({ action, reply: "I am listening.", text: "Call Anika", date: "2027-01-20", time: "20:00", repeat: "NONE", daysOfWeek: [], language: "", mode: "", ...extra });
beforeEach(() => vi.mocked(planTurn).mockReset());
afterAll(async () => { await prisma.$disconnect(); });

async function conversation() {
  const h = await makeHousehold({ withDevice: true });
  const started = await request(app).post(`${path}/sessions`).auth(h.elderAcc.token, { type: "bearer" });
  expect(started.status).toBe(200);
  return { ...h, sessionId: started.body.data.id as string };
}

describe("Sage integration with real authorization and PostgreSQL", () => {
  it("requires login, rejects caregiver sessions and rejects spoofed elder IDs", async () => {
    expect((await request(app).get(`${path}/preferences`)).status).toBe(401);
    const h = await conversation();
    expect((await request(app).post(`${path}/sessions`).auth(h.caregiver.token, { type: "bearer" })).status).toBe(403);
    const res = await request(app).post(`${path}/turn`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: h.sessionId, requestId: randomUUID(), text: "hi", elderId: randomUUID() });
    expect(res.status).toBe(400); expect(planTurn).not.toHaveBeenCalled();
  });
  it("requires confirmation, saves a real reminder, and replays a request without saving twice", async () => {
    const h = await conversation(); vi.mocked(planTurn).mockResolvedValue(mockPlan("SET_REMINDER") as never);
    const proposed = await request(app).post(`${path}/turn`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: h.sessionId, requestId: randomUUID(), text: "Remind me on January 20 at 8 pm to call Anika" });
    expect(proposed.status).toBe(200);
    expect(await prisma.reminder.count({ where: { elderId: h.elder.id } })).toBe(0);
    const body = { sessionId: h.sessionId, requestId: randomUUID(), actionId: proposed.body.data.pending.id, confirmed: true };
    const a = await request(app).post(`${path}/confirm`).auth(h.elderAcc.token, { type: "bearer" }).send(body);
    const b = await request(app).post(`${path}/confirm`).auth(h.elderAcc.token, { type: "bearer" }).send(body);
    expect(a.status).toBe(200); expect(b.body.data).toEqual(a.body.data);
    expect(await prisma.reminder.count({ where: { elderId: h.elder.id, source: "VOICE" } })).toBe(1);
  });
  it("rejects another elder's session and speech result", async () => {
    const a = await conversation(), b = await makeHousehold();
    expect((await request(app).post(`${path}/turn`).auth(b.elderAcc.token, { type: "bearer" }).send({ sessionId: a.sessionId, requestId: randomUUID(), text: "my vitals" })).status).toBe(404);
    expect((await request(app).post(`${path}/speech`).auth(b.elderAcc.token, { type: "bearer" }).send({ sessionId: a.sessionId, requestId: randomUUID() })).status).toBe(404);
  });
  it("cancels a pending write and rejects stale confirmation IDs", async () => {
    const h = await conversation(); vi.mocked(planTurn).mockResolvedValue(mockPlan("SET_REMINDER") as never);
    const p = await request(app).post(`${path}/turn`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: h.sessionId, requestId: randomUUID(), text: "reminder" });
    const result = await request(app).post(`${path}/confirm`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: h.sessionId, requestId: randomUUID(), actionId: p.body.data.pending.id, confirmed: false });
    expect(result.status).toBe(200);
    expect(await prisma.reminder.count({ where: { elderId: h.elder.id } })).toBe(0);
    const stale = await request(app).post(`${path}/confirm`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: h.sessionId, requestId: randomUUID(), actionId: p.body.data.pending.id, confirmed: true });
    expect(stale.status).toBe(409);
  });
  it("does not invent health data when the wearable is unavailable", async () => {
    const h = await makeHousehold();
    const started = await request(app).post(`${path}/sessions`).auth(h.elderAcc.token, { type: "bearer" });
    vi.mocked(planTurn).mockResolvedValue(mockPlan("READ_VITALS") as never);
    const res = await request(app).post(`${path}/turn`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: started.body.data.id, requestId: randomUUID(), text: "my oxygen reading" });
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(await prisma.reminder.count({ where: { elderId: h.elder.id } })).toBe(0);
  });
  it("preserves budgets after ending and restarting a conversation", async () => {
    const h = await conversation();
    await prisma.sageUsage.create({ data: { id: `${h.elder.id}:${new Date().toISOString().slice(0, 10)}`, elderId: h.elder.id, day: new Date().toISOString().slice(0, 10), turnCount: 100 } });
    await request(app).delete(`${path}/sessions/${h.sessionId}`).auth(h.elderAcc.token, { type: "bearer" });
    const started = await request(app).post(`${path}/sessions`).auth(h.elderAcc.token, { type: "bearer" });
    const result = await request(app).post(`${path}/turn`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: started.body.data.id, requestId: randomUUID(), text: "hello" });
    expect(result.status).toBe(429); expect(planTurn).not.toHaveBeenCalled();
  });
  it("reports stale simulated vitals honestly without a medical judgement", async () => {
    const h = await conversation(); vi.mocked(planTurn).mockResolvedValue(mockPlan("READ_VITALS") as never);
    await prisma.device.update({ where: { id: h.device!.id }, data: { lastHeartRate: 82, lastSpo2: 96, lastTelemetryAt: new Date(Date.now() - 3600000), lastTelemetrySimulated: true } });
    const res = await request(app).post(`${path}/turn`).auth(h.elderAcc.token, { type: "bearer" }).send({ sessionId: h.sessionId, requestId: randomUUID(), text: "my vitals" });
    expect(res.status).toBe(200); expect(res.body.data.text).toContain("not a fresh reading"); expect(res.body.data.text).toContain("simulated");
  });
  it("keeps saved memory opt-in and deletes it when disabled", async () => {
    const h = await conversation();
    const p = await request(app).get(`${path}/preferences`).auth(h.elderAcc.token, { type: "bearer" });
    expect(p.body.data.memoryEnabled).toBe(false);
    await prisma.sagePreference.update({ where: { elderId: h.elder.id }, data: { memoryEnabled: true, memories: ["Likes old songs"] } });
    const result = await request(app).delete(`${path}/memory`).auth(h.elderAcc.token, { type: "bearer" });
    expect(result.status).toBe(200);
    expect((await prisma.sagePreference.findUniqueOrThrow({ where: { elderId: h.elder.id } })).memories).toEqual([]);
    expect(await prisma.sageSession.count({ where: { elderId: h.elder.id } })).toBe(0);
  });
  it("creates one recurring reminder occurrence across overlapping workers", async () => {
    const h = await makeHousehold(); const now = new Date("2026-11-19T04:00:00Z");
    const r = await prisma.sageRoutine.create({ data: { elderId: h.elder.id, text: "Have water", time: "09:30", timezone: "Asia/Kolkata", nextDueAt: now } });
    await Promise.all([sendSageScheduled(now), sendSageScheduled(now)]);
    expect(await prisma.notification.count({ where: { recipientUserId: h.elderAcc.user.id, body: "Have water" } })).toBe(1);
    expect((await prisma.sageRoutine.findUniqueOrThrow({ where: { id: r.id } })).nextDueAt > now).toBe(true);
  });
  it("creates one daily check-in invitation and honours quiet hours", async () => {
    const h = await makeHousehold(); const now = new Date("2026-11-19T04:00:00Z");
    await prisma.sagePreference.create({ data: { elderId: h.elder.id, mode: "SCHEDULED", checkInTimes: ["09:30"] } });
    await sendSageScheduled(now); await sendSageScheduled(now);
    expect(await prisma.notification.count({ where: { recipientUserId: h.elderAcc.user.id, type: "VOICE_REMINDER" } })).toBe(1);
    await prisma.sagePreference.update({ where: { elderId: h.elder.id }, data: { checkInTimes: ["23:30"] } });
    await sendSageScheduled(new Date("2026-11-19T18:00:00Z"));
    expect(await prisma.notification.count({ where: { recipientUserId: h.elderAcc.user.id, type: "VOICE_REMINDER" } })).toBe(1);
  });
});

describe("streamed talk turns", () => {
  it("streams the reply text, then sentence audio, then done, grounded in the elder's records", async () => {
    const h = await conversation();
    vi.mocked(planTurn).mockResolvedValue(mockPlan("CHAT", { reply: "Hello Devendra, I hope your day is going well. What would you like to talk about?" }) as never);
    const res = await request(app).post(`${path}/stream?sessionId=${h.sessionId}&requestId=${randomUUID()}`)
      .auth(h.elderAcc.token, { type: "bearer" }).send({ text: "hello" });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("ndjson");
    const events = res.text.trim().split("\n").map(l => JSON.parse(l) as { type: string; reply?: { text: string } });
    expect(events[0]?.type).toBe("reply");
    expect(events.filter(e => e.type === "audio")).toHaveLength(2);
    expect(events.at(-1)?.type).toBe("done");
    const context = vi.mocked(planTurn).mock.calls[0]?.[1] as { records?: { alertsLast7Days: unknown } };
    expect(context.records).toBeDefined();
  });

  it("reports an error event instead of a fake reply for another elder's session", async () => {
    const a = await conversation(); const b = await conversation();
    const res = await request(app).post(`${path}/stream?sessionId=${a.sessionId}&requestId=${randomUUID()}`)
      .auth(b.elderAcc.token, { type: "bearer" }).send({ text: "my vitals" });
    expect(res.text).toContain('"type":"error"');
    expect(res.text).not.toContain('"type":"reply"');
  });
});
