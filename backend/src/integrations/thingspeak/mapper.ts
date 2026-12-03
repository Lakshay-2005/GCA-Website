import type { ThingSpeakFeedEntry } from "./client";
import type { NormalizedTelemetry } from "../../types/domain";

/**
 * Field mapping table — the single place ThingSpeak field numbers become domain
 * concepts. field1–field4 keep their original meaning for compatibility with
 * the existing hardware; field5/field6 are optional additions written by the
 * GCA firmware in firmware/ (docs/THINGSPEAK_SETUP.md).
 */
export const FIELD_MAP = {
  heartRate: "field1",
  spo2: "field2",
  fallStatus: "field3",
  wifiRssi: "field4",
  fallEventSeq: "field5",
  fallbackSmsStatus: "field6",
  /** Sensor health bits, plus movement, quality proxy and off-wrist from firmware >= 0.6.0 (see decodeBandField). */
  bandSignals: "field7",
} as const;

/**
 * Plausibility ranges. The MAX3010x reports 0 when no finger is detected or no
 * beat has been found yet; such readings are "unavailable", not zero.
 */
export const VALID_RANGES = {
  heartRate: { min: 25, max: 250 },
  spo2: { min: 50, max: 100 },
  wifiRssi: { min: -120, max: -1 },
} as const;

function toNumberOrNull(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (trimmed === "" || trimmed.toLowerCase() === "nan") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function inRange(value: number | null, range: { min: number; max: number }): boolean {
  return value !== null && value >= range.min && value <= range.max;
}

export interface BandSignals {
  accelDynG: number | null;
  signalQuality: number | null;
  offWrist: boolean | null;
}

/**
 * field7 from firmware >= 0.6.0 (layout in firmware/lib/gca_core/BandSignals.h):
 *   bit0 IMU ok | bit1 pulse oximeter ok | bit2 off-wrist | bit3 always 1 (extended format)
 *   bits 4-10 quality 0-100 | bits 11-18 movement code (0.002 g per step).
 * Older firmware sends only bits 0-1 (bit3 clear): nothing is invented, all three come back null.
 * Movement is null when the IMU was not working, so a dead IMU never looks like "perfectly still".
 */
export function decodeBandField(raw: string | null | undefined): BandSignals {
  const none: BandSignals = { accelDynG: null, signalQuality: null, offWrist: null };
  const n = toNumberOrNull(raw);
  if (n === null || !Number.isInteger(n) || n < 0 || n >= 1 << 19 || (n & 8) === 0) return none;
  const quality = (n >> 4) & 0x7f;
  return {
    accelDynG: n & 1 ? Math.round(((n >> 11) & 0xff) * 2) / 1000 : null,
    signalQuality: quality <= 100 ? quality : null,
    offWrist: (n & 4) !== 0,
  };
}

/** Converts a raw ThingSpeak feed entry into normalized, validated GCA telemetry. */
export function mapFeedEntryToTelemetry(entry: ThingSpeakFeedEntry): NormalizedTelemetry {
  const rejected: string[] = [];
  const pick = (key: "heartRate" | "spo2" | "wifiRssi") => {
    const raw = toNumberOrNull(entry[FIELD_MAP[key]]);
    if (raw === null || (key !== "wifiRssi" && raw === 0)) return null; // missing / sensor not reading
    if (!inRange(raw, VALID_RANGES[key])) {
      rejected.push(key);
      return null;
    }
    return Math.round(raw);
  };

  const fallRaw = toNumberOrNull(entry[FIELD_MAP.fallStatus]);
  const seqRaw = toNumberOrNull(entry[FIELD_MAP.fallEventSeq]);
  const fbRaw = toNumberOrNull(entry[FIELD_MAP.fallbackSmsStatus]);

  const band = decodeBandField(entry[FIELD_MAP.bandSignals]);
  return {
    heartRate: pick("heartRate"),
    spo2: pick("spo2"),
    fallStatus: fallRaw !== null && fallRaw >= 1,
    wifiRssi: pick("wifiRssi"),
    timestamp: entry.created_at,
    entryId: entry.entry_id,
    fallEventSeq: seqRaw !== null && Number.isInteger(seqRaw) && seqRaw >= 0 ? seqRaw : null,
    fallbackSmsStatus: fbRaw !== null && Number.isInteger(fbRaw) ? fbRaw : null,
    rejectedFields: rejected,
    ...band,
    simulated: false,
  };
}
