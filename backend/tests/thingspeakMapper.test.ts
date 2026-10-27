import { describe, expect, it } from "vitest";
import { mapFeedEntryToTelemetry } from "../src/integrations/thingspeak/mapper";

describe("mapFeedEntryToTelemetry", () => {
  it("maps ThingSpeak field numbers to normalized GCA telemetry fields", () => {
    const result = mapFeedEntryToTelemetry({
      created_at: "2026-08-20T10:00:00Z",
      entry_id: 1,
      field1: "82",
      field2: "96",
      field3: "0",
      field4: "-58",
    });

    expect(result).toMatchObject({
      heartRate: 82,
      spo2: 96,
      fallStatus: false,
      wifiRssi: -58,
      timestamp: "2026-08-20T10:00:00Z",
      entryId: 1,
      fallEventSeq: null,
      simulated: false,
    });
  });

  it("treats a positive fall field as fallStatus = true", () => {
    const result = mapFeedEntryToTelemetry({ created_at: "2026-08-20T10:00:00Z", entry_id: 2, field3: "1" });
    expect(result.fallStatus).toBe(true);
  });

  it("returns null for missing/empty fields rather than throwing", () => {
    const result = mapFeedEntryToTelemetry({ created_at: "2026-08-20T10:00:00Z", entry_id: 3 });
    expect(result.heartRate).toBeNull();
    expect(result.spo2).toBeNull();
    expect(result.wifiRssi).toBeNull();
    expect(result.fallStatus).toBe(false);
  });

  it("treats 0 / out-of-range sensor values as unavailable, never as real readings", () => {
    const result = mapFeedEntryToTelemetry({ created_at: "2026-08-20T10:00:00Z", entry_id: 4, field1: "0", field2: "137.5", field4: "5" });
    expect(result.heartRate).toBeNull();
    expect(result.spo2).toBeNull();
    expect(result.wifiRssi).toBeNull();
    expect(result.rejectedFields).toEqual(expect.arrayContaining(["spo2", "wifiRssi"]));
  });

  it("reads the optional firmware event sequence (field5) and fallback status (field6)", () => {
    const result = mapFeedEntryToTelemetry({ created_at: "2026-08-20T10:00:00Z", entry_id: 5, field3: "1", field5: "7", field6: "1" });
    expect(result).toMatchObject({ fallStatus: true, fallEventSeq: 7, fallbackSmsStatus: 1 });
  });

  it("rounds decimal readings sent by the firmware (e.g. 72.4 BPM)", () => {
    expect(mapFeedEntryToTelemetry({ created_at: "2026-08-20T10:00:00Z", entry_id: 6, field1: "72.4", field2: "97.0" })).toMatchObject({ heartRate: 72, spo2: 97 });
  });
});
