import { describe, expect, it } from "vitest";
import { parseDurationMs } from "../src/utils/time";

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
