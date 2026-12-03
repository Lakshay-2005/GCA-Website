/**
 * Contract for the personal-baseline model (a rolling 14-day heart-rate and SpO₂
 * baseline per elder). The live provider is `StatisticalBaselineProvider`
 * (baseline.engine.ts); `NotConfiguredBaselineProvider` remains for tests and
 * deployments that turn the feature off.
 *
 * Output is informational, never a diagnosis. Nothing in the UI may display
 * baseline output unless `state === "ready"`.
 *
 * Input is pre-aggregated into 15-minute windows (the same window the research
 * pipeline in ml/ uses) so a request never loads raw 20-second readings.
 * Simulated readings (`telemetry_readings.simulated = true`) are excluded by the
 * caller, and readings outside the mapper's plausibility ranges never reach the
 * database.
 */
export type BaselineState = "not_configured" | "collecting" | "ready" | "unavailable" | "error";

export type DayBlock = "night" | "morning" | "afternoon" | "evening";

export interface BaselineWindow {
  /** Start of the 15-minute window (UTC). */
  start: Date;
  /** Heart-rate readings in the window and their median (null when none). */
  hrCount: number;
  hrMedian: number | null;
  spo2Count: number;
  spo2Median: number | null;
}

export interface BaselineInput {
  elderId: string;
  timeZone: string;
  now: Date;
  requiredDays: number;
  /** Non-simulated windows, oldest first. */
  windows: BaselineWindow[];
}

export interface ChannelRange {
  /** Robust centre (median) and spread (scaled MAD, floored) of the elder's own windows. */
  median: number;
  spread: number;
  windows: number;
}

export type DeviationLevel = "usual" | "watch" | "unusual";

export interface ChannelDeviation {
  value: number;
  /** Robust z-score against the elder's usual range for this time of day. */
  z: number;
}

export interface BaselineResult {
  state: BaselineState;
  /** Completed local days with enough data collected so far (0 when not configured). */
  qualifiedDays: number;
  requiredDays: number;
  /** Present only when state === "ready". */
  baseline?: Record<DayBlock, { heartRate: ChannelRange | null; spo2: ChannelRange | null }>;
  /** Present only when ready and the last hour of data is current. */
  current?: {
    block: DayBlock;
    heartRate: ChannelDeviation | null;
    spo2: ChannelDeviation | null;
    level: DeviationLevel;
  };
  message: string;
}

export interface BaselineProvider {
  readonly name: string;
  evaluate(input: BaselineInput): Promise<BaselineResult>;
}

export const NotConfiguredBaselineProvider: BaselineProvider = {
  name: "none",
  async evaluate(input) {
    return { state: "not_configured", qualifiedDays: 0, requiredDays: input.requiredDays, message: "No baseline model is configured." };
  },
};
