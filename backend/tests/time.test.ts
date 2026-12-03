import { describe, expect, it } from "vitest";
import { parseDurationMs, utcOffsetMinutes } from "../src/utils/time";

describe("parseDurationMs", () => {
  it("parses seconds, minutes, hours, and days", () => {
    expect(parseDurationMs("30s")).toBe(30_000);
    expect(parseDurationMs("15m")).toBe(15 * 60_000);
    expect(parseDurationMs("2h")).toBe(2 * 60 * 60_000);
    expect(parseDurationMs("1d")).toBe(24 * 60 * 60_000);
  });

  it("throws on an invalid format", () => {
    expect(() => parseDurationMs("abc")).toThrow();
  });
});

describe("utcOffsetMinutes", () => {
  it("returns the zone offset at that instant, including half-hour zones and DST", () => {
    expect(utcOffsetMinutes("Asia/Kolkata", new Date("2026-12-03T10:00:00Z"))).toBe(330);
    expect(utcOffsetMinutes("UTC", new Date("2026-12-03T10:00:00Z"))).toBe(0);
    expect(utcOffsetMinutes("America/New_York", new Date("2026-01-15T12:00:00Z"))).toBe(-300);
    expect(utcOffsetMinutes("America/New_York", new Date("2026-07-15T12:00:00Z"))).toBe(-240);
  });
});
