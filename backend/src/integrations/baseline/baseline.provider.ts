/**
 * Contract for a future personal-baseline / anomaly model (e.g. a 14-day
 * heart-rate and SpO₂ baseline). No model exists yet: the only provider is
 * `NotConfiguredBaselineProvider`, which never produces a baseline or an
 * anomaly. Nothing in the UI may display baseline output until a real provider
 * returns `state: "ready"`.
 *
 * Data-quality requirements a real provider must enforce before "ready":
 *  - at least 14 calendar days of readings in the elder's timezone;
 *  - per day, ≥ 80 % of expected 20-second samples present while the wearable was worn;
 *  - simulated readings (`telemetry_readings.simulated = true`) are excluded;
 *  - readings outside the mapper's plausibility ranges are already discarded.
 * Output must be informational, never a diagnosis, and anomalies must be raised
 * through AlertService (type HEALTH_ANOMALY) so consent and escalation rules apply.
 */
export type BaselineState = "not_configured" | "collecting" | "ready" | "unavailable" | "error";

export interface BaselineInput {
  elderId: string;
  timeZone: string;
  /** Non-simulated readings, oldest first. */
  readings: { recordedAt: Date; heartRate: number | null; spo2: number | null }[];
}

export interface BaselineResult {
  state: BaselineState;
  /** Days of acceptable-quality data collected so far (0 when not configured). */
  qualifiedDays: number;
  requiredDays: number;
  /** Present only when state === "ready". */
  baseline?: { heartRate: { mean: number; sd: number }; spo2: { mean: number; sd: number } };
  message: string;
}

export interface BaselineProvider {
  readonly name: string;
  evaluate(input: BaselineInput): Promise<BaselineResult>;
}

export const NotConfiguredBaselineProvider: BaselineProvider = {
  name: "none",
  async evaluate() {
    return { state: "not_configured", qualifiedDays: 0, requiredDays: 14, message: "No baseline model is configured." };
  },
};
