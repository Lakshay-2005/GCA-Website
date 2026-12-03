import { env } from "../../config/env";

export interface ThingSpeakFeedEntry {
  created_at: string;
  entry_id: number;
  field1?: string | null;
  field2?: string | null;
  field3?: string | null;
  field4?: string | null;
  field5?: string | null;
  field6?: string | null;
  field7?: string | null;
}

export interface ThingSpeakChannelResponse {
  channel: { id: number; name?: string; last_entry_id?: number | null };
  feeds: ThingSpeakFeedEntry[];
}

export type ThingSpeakFetchError = "RATE_LIMITED" | "AUTH_FAILED" | "INVALID_CHANNEL" | "ERROR";

export class ThingSpeakError extends Error {
  constructor(
    public readonly kind: ThingSpeakFetchError,
    message: string,
  ) {
    super(message);
    this.name = "ThingSpeakError";
  }
}

/** ThingSpeak channel IDs are positive integers; anything else is a configuration error. */
export function isValidChannelId(channelId: string): boolean {
  return /^\d{1,12}$/.test(channelId) && Number(channelId) > 0;
}

/**
 * Raw ThingSpeak HTTP client (read side) — the only module that knows the REST
 * shape or read credentials. GET /channels/<id>/feeds.json?results=N[&api_key=KEY]
 * (https://www.mathworks.com/help/thingspeak/readdata.html).
 */
export const ThingSpeakClient = {
  async fetchFeeds(channelId: string, results: number, readApiKey?: string | null): Promise<unknown> {
    if (!isValidChannelId(channelId)) throw new ThingSpeakError("INVALID_CHANNEL", "Channel ID must be numeric.");
    const url = new URL(`/channels/${channelId}/feeds.json`, env.THINGSPEAK_BASE_URL);
    url.searchParams.set("results", String(results));
    const key = readApiKey || env.THINGSPEAK_READ_API_KEY;
    if (key) url.searchParams.set("api_key", key);

    let response: Response;
    try {
      response = await fetch(url.toString(), { signal: AbortSignal.timeout(env.THINGSPEAK_TIMEOUT_MS) });
    } catch (err) {
      throw new ThingSpeakError("ERROR", (err as Error).name === "TimeoutError" ? "ThingSpeak request timed out." : "ThingSpeak unreachable.");
    }
    if (response.status === 429) throw new ThingSpeakError("RATE_LIMITED", "ThingSpeak rate limit reached.");
    if (response.status === 401 || response.status === 403) throw new ThingSpeakError("AUTH_FAILED", "ThingSpeak rejected the read key.");
    if (response.status === 404) throw new ThingSpeakError("INVALID_CHANNEL", "ThingSpeak channel not found.");
    if (!response.ok) throw new ThingSpeakError("ERROR", `ThingSpeak returned HTTP ${response.status}.`);

    const body = await response.json().catch(() => null);
    // A private channel read without a valid key returns -1 with HTTP 200.
    if (body === -1 || body === "-1") throw new ThingSpeakError("AUTH_FAILED", "ThingSpeak denied access (private channel needs a read key).");
    return body;
  },
};
