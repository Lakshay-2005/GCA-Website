import { ThingSpeakClient } from "./client";
import { parseThingSpeakResponse } from "./parser";
import { mapFeedEntryToTelemetry } from "./mapper";
import { logger } from "../../utils/logger";
import type { NormalizedTelemetry } from "../../types/domain";

/**
 * ThingSpeak integration facade (docs/10 §8, docs/16 §17).
 * The only export other backend modules should use. Downstream code
 * receives normalized telemetry and never the ThingSpeak wire format.
 */
export const ThingSpeakService = {
  async fetchLatestTelemetry(channelId: string): Promise<NormalizedTelemetry | null> {
    const raw = await ThingSpeakClient.fetchFeeds(channelId, 1);
    let parsed;
    try {
      parsed = parseThingSpeakResponse(raw);
    } catch (err) {
      logger.warn({ err, channelId }, "Malformed ThingSpeak response");
      return null;
    }

    const latest = parsed.feeds.at(-1);
    if (!latest) return null;
    return mapFeedEntryToTelemetry(latest);
  },

  async fetchRecentTelemetry(channelId: string, results: number): Promise<NormalizedTelemetry[]> {
    const raw = await ThingSpeakClient.fetchFeeds(channelId, results);
    const parsed = parseThingSpeakResponse(raw);
    return parsed.feeds.map(mapFeedEntryToTelemetry);
  },
};
