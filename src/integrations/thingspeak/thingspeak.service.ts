import { env } from "../../config/env";
import { RealThingSpeakProvider } from "./realProvider";
import { MockTelemetryProvider } from "./mockProvider";
import type { TelemetryProvider } from "./provider";

/**
 * Telemetry provider facade (docs/10 §8, docs/16 §17, §20). The only export
 * other backend modules should use. Downstream code receives normalized
 * telemetry and never knows whether it came from ThingSpeak or the
 * development mock — selection is entirely driven by `TELEMETRY_MODE`.
 */
export const ThingSpeakService: TelemetryProvider = env.TELEMETRY_MODE === "thingspeak" ? RealThingSpeakProvider : MockTelemetryProvider;

export type { TelemetryProvider } from "./provider";
