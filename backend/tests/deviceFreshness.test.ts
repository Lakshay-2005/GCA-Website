import { describe, expect, it } from "vitest";
import { deriveDeviceFreshness } from "../src/services/telemetry.service";

describe("deriveDeviceFreshness", () => {
  it("is ONLINE within the stale threshold", () => {
    expect(deriveDeviceFreshness(new Date())).toBe("ONLINE");
  });

  it("is STALE beyond the stale threshold but within the offline threshold", () => {
    expect(deriveDeviceFreshness(new Date(Date.now() - 90_000))).toBe("STALE");
  });

  it("is OFFLINE beyond the offline threshold", () => {
    expect(deriveDeviceFreshness(new Date(Date.now() - 200_000))).toBe("OFFLINE");
  });

  it("is OFFLINE when there is no telemetry at all", () => {
    expect(deriveDeviceFreshness(null)).toBe("OFFLINE");
  });
});
