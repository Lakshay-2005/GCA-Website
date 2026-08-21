import { prisma } from "../db/prisma";
import { ThingSpeakService } from "../integrations/thingspeak/thingspeak.service";
import { TelemetryService, deriveDeviceFreshness } from "../services/telemetry.service";
import { AlertService } from "../services/alert.service";
import { emitToElderWatchers } from "../realtime/socket";
import { env } from "../config/env";
import { logger } from "../utils/logger";

/**
 * Periodic ThingSpeak polling (docs/10 §10, docs/16 §13).
 * The current hardware uploads telemetry approximately every 20 seconds —
 * this job mirrors that cadence. It is the ONLY place that turns raw
 * ThingSpeak data into application state and events.
 */
async function pollOnce() {
  const devices = await prisma.device.findMany({
    where: { status: { not: "DISABLED" }, elderId: { not: null }, telemetrySource: { isNot: null } },
    include: { telemetrySource: true },
  });

  for (const device of devices) {
    if (!device.telemetrySource || !device.elderId) continue;

    try {
      const telemetry = await ThingSpeakService.fetchLatestTelemetry(device.telemetrySource.channelId);
      if (!telemetry) continue;

      const recordedAt = new Date(telemetry.timestamp);
      if (device.lastTelemetryAt && recordedAt <= device.lastTelemetryAt) continue; // no new sample yet

      await TelemetryService.recordReading(device.id, device.elderId, {
        heartRate: telemetry.heartRate,
        spo2: telemetry.spo2,
        fallStatus: telemetry.fallStatus,
        wifiRssi: telemetry.wifiRssi,
        recordedAt,
      });

      emitToElderWatchers(device.elderId, "telemetry.updated", {
        elderId: device.elderId,
        deviceId: device.id,
        heartRate: telemetry.heartRate,
        spo2: telemetry.spo2,
        fallStatus: telemetry.fallStatus,
        wifiRssi: telemetry.wifiRssi,
        timestamp: telemetry.timestamp,
        freshness: deriveDeviceFreshness(recordedAt),
      });

      // Current-prototype fall signal → GCA emergency alert (docs/14 §7-8; final
      // fall-detection algorithm is out of scope and owned by the algorithm team).
      if (telemetry.fallStatus) {
        await AlertService.createAlert({
          elderId: device.elderId,
          deviceId: device.id,
          type: "FALL",
          severity: "EMERGENCY",
          triggerSource: "HARDWARE_FALL",
          sensorSnapshot: telemetry as never,
          dedupeKey: `FALL:${device.elderId}`,
        });
      }
    } catch (err) {
      logger.warn({ err, deviceId: device.id }, "Telemetry polling failed for device");
    }
  }
}

export function startTelemetryPollingJob() {
  const interval = setInterval(() => {
    pollOnce().catch((err) => logger.error({ err }, "Telemetry polling job failed"));
  }, env.THINGSPEAK_POLL_INTERVAL_MS);
  interval.unref();
  return interval;
}
