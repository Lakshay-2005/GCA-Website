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

  it("is NO_DATA (not a reassuring state) when the device has never reported", () => {
    expect(deriveDeviceFreshness(null)).toBe("NO_DATA");
  });
});
