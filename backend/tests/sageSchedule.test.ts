import { describe, expect, it } from "vitest";
import { inQuietHours, localInstant, nextOccurrence, stableId } from "../src/services/sage.schedule";
import { validateWav } from "../src/integrations/sage/sage.providers";

describe("Sage schedule and media boundaries", () => {
  it("handles overnight quiet hours and a disabled quiet window", () => {
    expect(inQuietHours("23:00", "22:00", "07:00")).toBe(true);
    expect(inQuietHours("06:59", "22:00", "07:00")).toBe(true);
    expect(inQuietHours("07:00", "22:00", "07:00")).toBe(false);
    expect(inQuietHours("12:00", "12:00", "12:00")).toBe(false);
  });
  it("keeps daily local time when crossing midnight in India", () => {
    expect(nextOccurrence("08:00", [], "Asia/Kolkata", new Date("2026-11-19T04:00:00Z")).toISOString()).toBe("2026-11-20T02:30:00.000Z");
  });
  it("skips a nonexistent DST time and honours weekly days", () => {
    expect(() => localInstant("2026-03-08", "02:30", "America/New_York")).toThrow();
    expect(nextOccurrence("08:00", [1], "Asia/Kolkata", new Date("2026-11-19T04:00:00Z")).toISOString()).toBe("2026-11-23T02:30:00.000Z");
  });
  it("rejects invalid calendar dates, unsupported audio and oversized recordings", () => {
    expect(() => localInstant("2026-02-30", "08:00", "Asia/Kolkata")).toThrow();
    expect(() => validateWav(Buffer.from("not audio"))).toThrow();
    expect(() => validateWav(Buffer.alloc(2000001))).toThrow();
  });
  it("uses stable but distinct identifiers for reminder occurrences", () => {
    expect(stableId("same")).toBe(stableId("same"));
    expect(stableId("next")).not.toBe(stableId("same"));
    expect(stableId("same")).toMatch(/^[a-f0-9-]{36}$/);
  });
});
