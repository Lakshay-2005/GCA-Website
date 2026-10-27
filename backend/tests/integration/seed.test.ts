import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import { randomBytes } from "crypto";
import path from "path";
import { prisma } from "../../src/db/prisma";

/**
 * Runs the real demo seed script against the test database to check it is
 * safe on databases that already hold data: legacy invented readings get
 * labelled simulated, and configuration made after seeding is preserved.
 */
const backendDir = path.resolve(__dirname, "../..");
const passwords = Object.fromEntries(
  ["ADMIN", "CAREGIVER", "ELDER", "TRUSTED_CONTACT"].map((r) => [`DEMO_PASSWORD_${r}`, randomBytes(18).toString("base64")]),
);

function runSeed() {
  execFileSync(process.execPath, [path.join(backendDir, "node_modules", "tsx", "dist", "cli.mjs"), "prisma/seed.ts"], {
    cwd: backendDir,
    env: { ...process.env, ...passwords, NODE_ENV: "test" },
    stdio: "pipe",
  });
}

async function demoDevice() {
  return prisma.device.findUniqueOrThrow({ where: { deviceIdentifier: "GCA-DEMO-0001" }, include: { telemetrySource: true } });
}

beforeAll(() => runSeed(), 120_000);
afterAll(async () => {
  await prisma.$disconnect();
});

describe("demo seed on an existing database", () => {
  it("labels legacy readings without a ThingSpeak entry id as simulated", async () => {
    const device = await demoDevice();
    await prisma.telemetrySource.update({ where: { deviceId: device.id }, data: { channelId: "DEMO-NOT-A-REAL-CHANNEL" } });
    const legacy = await prisma.telemetryReading.create({
      data: { deviceId: device.id, elderId: device.elderId!, heartRate: 82, spo2: 96, recordedAt: new Date(), simulated: false },
    });
    await prisma.device.update({ where: { id: device.id }, data: { lastTelemetryAt: new Date(), lastHeartRate: 82, lastTelemetrySimulated: false } });

    runSeed();

    expect((await prisma.telemetryReading.findUniqueOrThrow({ where: { id: legacy.id } })).simulated).toBe(true);
    expect((await demoDevice()).lastTelemetrySimulated).toBe(true);
  }, 120_000);

  it("keeps a real channel, read key and profile edits made after seeding", async () => {
    const device = await demoDevice();
    await prisma.telemetrySource.update({ where: { deviceId: device.id }, data: { channelId: "123456", readApiKey: "REALREADKEY12345" } });
    const elder = await prisma.elder.findUniqueOrThrow({ where: { id: device.elderId! } });
    await prisma.elder.update({ where: { id: elder.id }, data: { address: "Edited in the app" } });

    runSeed();

    const after = await demoDevice();
    expect(after.telemetrySource?.channelId).toBe("123456");
    expect(after.telemetrySource?.readApiKey).toBe("REALREADKEY12345");
    expect((await prisma.elder.findUniqueOrThrow({ where: { id: elder.id } })).address).toBe("Edited in the app");

    // Restore the placeholder so other runs start from the documented demo state.
    await prisma.telemetrySource.update({ where: { deviceId: device.id }, data: { channelId: "DEMO-NOT-A-REAL-CHANNEL", readApiKey: null } });
  }, 120_000);

  it("never creates a second household", async () => {
    runSeed();
    expect(await prisma.user.count({ where: { email: { in: ["devendra@gca.test", "kavita@gca.test", "aarav@gca.test", "lakshay@gca.test"] } } })).toBe(4);
    expect(await prisma.device.count({ where: { deviceIdentifier: "GCA-DEMO-0001" } })).toBe(1);
  }, 120_000);
});
