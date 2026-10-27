import type { NormalizedTelemetry } from "../../types/domain";

/**
 * Telemetry source abstraction. The real ThingSpeak provider and the mock both
 * return entries newer than `lastEntryId`, oldest first. Downstream code never
 * knows which one is active except through the explicit `simulated` flag.
 */
export interface TelemetrySourceRef {
  channelId: string;
  readApiKey?: string | null;
  lastEntryId?: number | null;
}

export interface TelemetryProvider {
  readonly mode: "thingspeak" | "mock";
  fetchNewEntries(source: TelemetrySourceRef): Promise<NormalizedTelemetry[]>;
}
