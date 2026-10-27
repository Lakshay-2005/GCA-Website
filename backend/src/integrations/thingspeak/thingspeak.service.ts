import { env } from "../../config/env";
import { RealThingSpeakProvider } from "./realProvider";
import { MockTelemetryProvider } from "./mockProvider";
import type { TelemetryProvider } from "./provider";

/** Telemetry provider facade, selected by TELEMETRY_MODE. */
export const ThingSpeakService: TelemetryProvider = env.TELEMETRY_MODE === "thingspeak" ? RealThingSpeakProvider : MockTelemetryProvider;

export type { TelemetryProvider } from "./provider";
