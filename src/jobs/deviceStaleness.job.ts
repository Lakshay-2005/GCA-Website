import { prisma } from "../db/prisma";
import { deriveDeviceFreshness } from "../services/telemetry.service";
import { AlertService } from "../services/alert.service";
import { emitToElderWatchers } from "../realtime/socket";
import { logger } from "../utils/logger";

const CHECK_INTERVAL_MS = 30_000;

/** Device offline/stale detection from telemetry recency (docs/16 §22, docs/06 §13). */
async function checkOnce() {
  const devices = await prisma.device.findMany({ where: { status: { in: ["ACTIVE", "STALE"] }, elderId: { not: null } } });

  for (const device of devices) {
    const freshness = deriveDeviceFreshness(device.lastTelemetryAt);
    const elderId = device.elderId as string;

    if (freshness === "OFFLINE" && device.status !== "OFFLINE") {
      const updated = await prisma.device.update({ where: { id: device.id }, data: { status: "OFFLINE" } });
      emitToElderWatchers(elderId, "device.offline", { deviceId: device.id, status: updated.status });
      emitToElderWatchers(elderId, "device.updated", { deviceId: device.id, status: updated.status, freshness });
      await AlertService.createAlert({
        elderId,
        deviceId: device.id,
        type: "DEVICE_OFFLINE",
        severity: "WARNING",
        dedupeKey: `DEVICE_OFFLINE:${device.id}`,
      });
    } else if (freshness === "STALE" && device.status === "ACTIVE") {
      const updated = await prisma.device.update({ where: { id: device.id }, data: { status: "STALE" } });
      emitToElderWatchers(elderId, "device.updated", { deviceId: device.id, status: updated.status, freshness });
      await AlertService.createAlert({
        elderId,
        deviceId: device.id,
        type: "TELEMETRY_STALE",
        severity: "INFORMATIONAL",
        dedupeKey: `TELEMETRY_STALE:${device.id}`,
      });
    } else if (freshness === "ONLINE" && device.status !== "ACTIVE") {
      const updated = await prisma.device.update({ where: { id: device.id }, data: { status: "ACTIVE" } });
      emitToElderWatchers(elderId, "device.updated", { deviceId: device.id, status: updated.status, freshness });
    }
  }
}

export function startDeviceStalenessJob() {
  const interval = setInterval(() => {
    checkOnce().catch((err) => logger.error({ err }, "Device staleness job failed"));
  }, CHECK_INTERVAL_MS);
  interval.unref();
  return interval;
}
