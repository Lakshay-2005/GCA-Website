import { env } from "../../config/env";
import { AppError } from "../../errors/AppError";
import { logger } from "../../utils/logger";

export interface ThingSpeakFeedEntry {
  created_at: string;
  entry_id: number;
  field1?: string | null;
  field2?: string | null;
  field3?: string | null;
  field4?: string | null;
}

export interface ThingSpeakChannelResponse {
  channel: { id: number; name?: string };
  feeds: ThingSpeakFeedEntry[];
}

/**
 * Raw ThingSpeak HTTP client (docs/10 §8, docs/16 §17).
 * This is the ONLY module allowed to know about ThingSpeak's REST shape,
 * field numbers, or read credentials. Nothing else in the backend — and
 * nothing in the frontend — may reach ThingSpeak directly.
 */
export const ThingSpeakClient = {
  async fetchFeeds(channelId: string, results = 1): Promise<ThingSpeakChannelResponse> {
    const url = new URL(`/channels/${channelId}/feeds.json`, env.THINGSPEAK_BASE_URL);
    url.searchParams.set("results", String(results));
    if (env.THINGSPEAK_READ_API_KEY) {
      url.searchParams.set("api_key", env.THINGSPEAK_READ_API_KEY);
    }

    try {
      const response = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) {
        throw AppError.serviceUnavailable("The telemetry provider is currently unavailable.");
      }
      return (await response.json()) as ThingSpeakChannelResponse;
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.warn({ err, channelId }, "ThingSpeak fetch failed");
      throw AppError.serviceUnavailable("The telemetry provider is currently unavailable.");
    }
  },
};
