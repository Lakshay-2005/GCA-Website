import { prisma } from "../db/prisma";
import { deriveDeviceFreshness } from "../services/telemetry.service";
import { AlertService } from "../services/alert.service";
import { emitDeviceEvent } from "../realtime/socket";
import { startIntervalJob } from "./runner";

/**
 * Device stale/offline detection from the timestamp of the newest reading.
 * Status changes are conditional updates (idempotent across instances), and
 * alerts dedupe on an open-alert key per device.
 */
export async function checkDeviceStaleness() {
  const devices = await prisma.device.findMany({ where: { status: { in: ["ACTIVE", "STALE", "OFFLINE"] }, elderId: { not: null } } });

  for (const device of devices) {
    const freshness = deriveDeviceFreshness(device.lastTelemetryAt);
    const elderId = device.elderId as string;
    if (freshness === "NO_DATA") continue; // never reported: shown as "no data yet", not as an outage

    const target = freshness === "ONLINE" ? "ACTIVE" : freshness;
    if (device.status === target) continue;

    const changed = await prisma.device.updateMany({ where: { id: device.id, status: device.status }, data: { status: target } });
    if (changed.count !== 1) continue;
    emitDeviceEvent(elderId, "device.updated", { deviceId: device.id, status: target, freshness });

    if (target === "OFFLINE") {
      emitDeviceEvent(elderId, "device.offline", { deviceId: device.id, status: target });
      await AlertService.createAlert({
        elderId,
        deviceId: device.id,
        type: "DEVICE_OFFLINE",
        severity: "WARNING",
        dedupeKey: `DEVICE_OFFLINE:${device.id}`,
        timelineNote: "No telemetry received within the offline threshold. Fall detection via the wearable is unavailable while offline.",
      });
    } else if (target === "STALE" && device.status === "ACTIVE") {
      await AlertService.createAlert({
        elderId,
        deviceId: device.id,
        type: "TELEMETRY_STALE",
        severity: "INFORMATIONAL",
        dedupeKey: `TELEMETRY_STALE:${device.id}`,
        timelineNote: "Telemetry is delayed beyond the stale threshold.",
      });
    }
  }
}

export function startDeviceStalenessJob() {
  return startIntervalJob("deviceStaleness", 30_000, checkDeviceStaleness);
}
