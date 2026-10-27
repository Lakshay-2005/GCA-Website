import type { TelemetryProvider } from "./provider";
import type { NormalizedTelemetry } from "../../types/domain";

/**
 * Development/demo telemetry source (docs/16 §20 test-mode requirement).
 * Generates plausible, slowly-varying vitals per channel so the whole
 * pipeline — polling job, alert creation, WebSocket events, dashboard,
 * reports — can be exercised end-to-end before the physical wearable is
 * available. Selected via `TELEMETRY_MODE=mock` (the default); switching to
 * `TELEMETRY_MODE=thingspeak` swaps in `RealThingSpeakProvider` with no
 * changes anywhere else in the app.
 */

interface ChannelState {
  heartRate: number;
  spo2: number;
  wifiRssi: number;
}

const FALL_PROBABILITY = 0.003; // ~1 in 333 polls (roughly once every ~2h at a 20s cadence)

const channelState = new Map<string, ChannelState>();

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function step(current: number, min: number, max: number, maxDelta: number) {
  const delta = (Math.random() * 2 - 1) * maxDelta;
  return Math.round(clamp(current + delta, min, max));
}

function getOrInitState(channelId: string): ChannelState {
  let state = channelState.get(channelId);
  if (!state) {
    state = { heartRate: 72, spo2: 97, wifiRssi: -55 };
    channelState.set(channelId, state);
  }
  return state;
}

function nextReading(channelId: string): NormalizedTelemetry {
  const state = getOrInitState(channelId);
  state.heartRate = step(state.heartRate, 55, 115, 4);
  state.spo2 = step(state.spo2, 92, 100, 2);
  state.wifiRssi = step(state.wifiRssi, -90, -35, 5);

  const fallStatus = Math.random() < FALL_PROBABILITY;

  return {
    heartRate: state.heartRate,
    spo2: state.spo2,
    fallStatus,
    wifiRssi: state.wifiRssi,
    timestamp: new Date().toISOString(),
  };
}

export const MockTelemetryProvider: TelemetryProvider = {
  async fetchLatestTelemetry(channelId: string): Promise<NormalizedTelemetry | null> {
    return nextReading(channelId);
  },

  async fetchRecentTelemetry(channelId: string, results: number): Promise<NormalizedTelemetry[]> {
    return Array.from({ length: Math.max(1, results) }, () => nextReading(channelId));
  },
};
