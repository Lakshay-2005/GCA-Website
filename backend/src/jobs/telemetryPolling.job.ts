import { prisma } from "../db/prisma";
import { ThingSpeakService } from "../integrations/thingspeak/thingspeak.service";
import { ThingSpeakError, isValidChannelId } from "../integrations/thingspeak/client";
import { TelemetryService } from "../services/telemetry.service";
import { env } from "../config/env";
import { logger } from "../utils/logger";
import { mapLimit, startIntervalJob } from "./runner";

/**
 * Periodic telemetry polling — the only place raw ThingSpeak data becomes
 * application state. Fetches every entry newer than the last ingested
 * entry_id, so a fall-flagged entry is not skipped when uploads arrive faster
 * than polls or after a short backend outage. Per-source poll status is
 * persisted for operational health.
 */
export async function pollOnce() {
  const devices = await prisma.device.findMany({
    where: { status: { not: "DISABLED" }, elderId: { not: null }, telemetrySource: { isNot: null } },
    include: { telemetrySource: true },
  });

  await mapLimit(devices, 5, async (device) => {
    const source = device.telemetrySource;
    if (!source || !device.elderId) return;
    const elderId = device.elderId;

    if (ThingSpeakService.mode === "thingspeak" && !isValidChannelId(source.channelId)) {
      await prisma.telemetrySource.update({
        where: { id: source.id },
        data: { lastPolledAt: new Date(), lastPollStatus: "INVALID_CHANNEL", lastPollError: "Channel ID is not a numeric ThingSpeak channel ID." },
      });
      return;
    }

    try {
      const entries = await ThingSpeakService.fetchNewEntries({ channelId: source.channelId, readApiKey: source.readApiKey, lastEntryId: source.lastEntryId });
      const firstSync = source.lastEntryId == null;
      let maxEntryId = source.lastEntryId ?? null;
      for (const entry of entries) {
        await TelemetryService.ingest({ id: device.id, elderId }, entry, { firstSync });
        if (entry.entryId != null) maxEntryId = Math.max(maxEntryId ?? 0, entry.entryId);
      }
      await prisma.telemetrySource.update({
        where: { id: source.id },
        data: {
          lastPolledAt: new Date(),
          lastPollStatus: ThingSpeakService.mode === "mock" ? "SIMULATED" : entries.length ? "OK" : "EMPTY",
          lastPollError: null,
          consecutiveFailures: 0,
          ...(maxEntryId != null ? { lastEntryId: maxEntryId } : {}),
        },
      });
    } catch (err) {
      const kind = err instanceof ThingSpeakError ? err.kind : "ERROR";
      const message = err instanceof ThingSpeakError ? err.message : "Unexpected polling error.";
      logger.warn({ deviceId: device.id, kind }, "Telemetry polling failed for device");
      await prisma.telemetrySource.update({
        where: { id: source.id },
        data: { lastPolledAt: new Date(), lastPollStatus: kind, lastPollError: message, consecutiveFailures: { increment: 1 } },
      });
    }
  });
}

export function startTelemetryPollingJob() {
  return startIntervalJob("telemetryPolling", env.THINGSPEAK_POLL_INTERVAL_MS, pollOnce);
}
