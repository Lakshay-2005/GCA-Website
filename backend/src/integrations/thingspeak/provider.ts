import type { NormalizedTelemetry } from "../../types/domain";

/**
 * Telemetry source abstraction (docs/16 §13, §17). Both the real ThingSpeak
 * client and the development mock implement this same shape, so
 * `telemetryPolling.job.ts` and everything downstream of it (TelemetryService,
 * AlertService, WebSocket events, the frontend) never know or care which one
 * is active — only `thingspeak.service.ts` selects between them via
 * `TELEMETRY_MODE`.
 */
export interface TelemetryProvider {
  fetchLatestTelemetry(channelId: string): Promise<NormalizedTelemetry | null>;
  fetchRecentTelemetry(channelId: string, results: number): Promise<NormalizedTelemetry[]>;
}
