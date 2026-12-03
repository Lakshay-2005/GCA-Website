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

import { decodeBandField } from "../src/integrations/thingspeak/mapper";

describe("decodeBandField (field7)", () => {
  it("decodes the shared firmware test vector: IMU ok, pox ok, quality 87, movement 0.1 g", () => {
    expect(decodeBandField("103803")).toEqual({ accelDynG: 0.1, signalQuality: 87, offWrist: false });
  });
  it("reads off-wrist, and reports movement as unknown when the IMU is not working", () => {
    expect(decodeBandField(String(1 | 4 | 8))).toEqual({ accelDynG: 0, signalQuality: 0, offWrist: true });
    expect(decodeBandField(String(2 | 8 | (50 << 4) | (20 << 11)))).toEqual({ accelDynG: null, signalQuality: 50, offWrist: false });
  });
  it("saturates movement at code 255", () => {
    expect(decodeBandField(String(3 | 8 | (100 << 4) | (255 << 11))).accelDynG).toBe(0.51);
  });
  it("returns nulls for legacy firmware (health bits only), blanks and junk", () => {
    for (const raw of ["3", "0", "1", "", null, undefined, "abc", "-1", "1.5", String(1 << 19)]) {
      expect(decodeBandField(raw as string)).toEqual({ accelDynG: null, signalQuality: null, offWrist: null });
    }
  });
  it("is wired into the feed mapper", () => {
    const t = mapFeedEntryToTelemetry({ created_at: "2026-12-03T10:00:00Z", entry_id: 9, field1: "72", field2: "97", field7: "103803" } as never);
    expect(t).toMatchObject({ accelDynG: 0.1, signalQuality: 87, offWrist: false });
  });
});
