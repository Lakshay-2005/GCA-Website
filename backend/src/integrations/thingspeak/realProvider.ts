import { env } from "../../config/env";
import { ThingSpeakClient, ThingSpeakError } from "./client";
import { parseThingSpeakResponse } from "./parser";
import { mapFeedEntryToTelemetry } from "./mapper";
import type { TelemetryProvider } from "./provider";

/** Production telemetry source: the real ThingSpeak REST API. */
export const RealThingSpeakProvider: TelemetryProvider = {
  mode: "thingspeak",

  async fetchNewEntries(source) {
    // The first sync only needs the latest entry to establish a baseline.
    const results = source.lastEntryId == null ? 1 : env.THINGSPEAK_FETCH_RESULTS;
    const raw = await ThingSpeakClient.fetchFeeds(source.channelId, results, source.readApiKey);
    let parsed;
    try {
      parsed = parseThingSpeakResponse(raw);
    } catch {
      throw new ThingSpeakError("ERROR", "Malformed ThingSpeak response.");
    }
    return parsed.feeds
      .filter((f) => source.lastEntryId == null || f.entry_id > source.lastEntryId)
      .sort((a, b) => a.entry_id - b.entry_id)
      .map(mapFeedEntryToTelemetry);
  },
};
