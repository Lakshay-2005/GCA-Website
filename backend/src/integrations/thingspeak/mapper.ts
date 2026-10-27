import type { ThingSpeakFeedEntry } from "./client";
import type { NormalizedTelemetry } from "../../types/domain";

/**
 * Field mapping table (docs/16 §12, docs/06 §14).
 * This is the single place ThingSpeak field numbers are translated into
 * domain concepts. The rest of the application must never see field1..field4.
 */
const FIELD_MAP = {
  heartRate: "field1",
  spo2: "field2",
  fallStatus: "field3",
  wifiRssi: "field4",
} as const;

function toNumberOrNull(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Converts a raw ThingSpeak feed entry into normalized GCA telemetry. */
export function mapFeedEntryToTelemetry(entry: ThingSpeakFeedEntry): NormalizedTelemetry {
  const fallRaw = toNumberOrNull(entry[FIELD_MAP.fallStatus]);
  return {
    heartRate: toNumberOrNull(entry[FIELD_MAP.heartRate]),
    spo2: toNumberOrNull(entry[FIELD_MAP.spo2]),
    fallStatus: fallRaw !== null && fallRaw > 0,
    wifiRssi: toNumberOrNull(entry[FIELD_MAP.wifiRssi]),
    timestamp: entry.created_at,
  };
}
