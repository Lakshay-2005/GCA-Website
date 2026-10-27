import type { TelemetryProvider } from "./provider";
import type { NormalizedTelemetry } from "../../types/domain";

/**
 * Development telemetry source (TELEMETRY_MODE=mock). Produces slowly varying,
 * explicitly simulated vitals so the dashboard pipeline can be exercised
 * without hardware. Every reading carries `simulated: true`, which the UI
 * surfaces. It never fabricates falls — use the caregiver "simulate telemetry"
 * panel to inject one deliberately.
 */
interface ChannelState {
  heartRate: number;
  spo2: number;
  wifiRssi: number;
}

const channelState = new Map<string, ChannelState>();

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function step(current: number, min: number, max: number, maxDelta: number) {
  return Math.round(clamp(current + (Math.random() * 2 - 1) * maxDelta, min, max));
}

export function nextSimulatedReading(channelId: string): NormalizedTelemetry {
  let state = channelState.get(channelId);
  if (!state) {
    state = { heartRate: 72, spo2: 97, wifiRssi: -55 };
    channelState.set(channelId, state);
  }
  state.heartRate = step(state.heartRate, 55, 115, 4);
  state.spo2 = step(state.spo2, 92, 100, 2);
  state.wifiRssi = step(state.wifiRssi, -90, -35, 5);
  return {
    heartRate: state.heartRate,
    spo2: state.spo2,
    fallStatus: false,
    wifiRssi: state.wifiRssi,
    timestamp: new Date().toISOString(),
    simulated: true,
  };
}

export const MockTelemetryProvider: TelemetryProvider = {
  mode: "mock",
  async fetchNewEntries(source) {
    return [nextSimulatedReading(source.channelId)];
  },
};
