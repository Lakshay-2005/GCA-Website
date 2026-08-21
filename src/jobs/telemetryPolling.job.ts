import { prisma } from "../db/prisma";
import { ThingSpeakService } from "../integrations/thingspeak/thingspeak.service";
import { TelemetryService } from "../services/telemetry.service";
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

      await TelemetryService.ingest({ id: device.id, elderId: device.elderId }, telemetry);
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
