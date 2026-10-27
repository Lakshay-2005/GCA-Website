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

    expect(result).toEqual({
      heartRate: 82,
      spo2: 96,
      fallStatus: false,
      wifiRssi: -58,
      timestamp: "2026-08-20T10:00:00Z",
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
});
