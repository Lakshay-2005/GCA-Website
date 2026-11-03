import { describe, expect, it } from "vitest";
import { contentVersion, gsmText } from "../src/services/emergencySettings.service";
import { isVisibleToTrustedContact } from "../src/services/alertView";

describe("wearable config helpers", () => {
  it("keeps SMS text GSM-safe, single-line and within the device limit", () => {
    expect(gsmText('Fall "now"\nplease 🙏 check')).toBe("Fall now please  check");
    expect(gsmText("x".repeat(200))).toHaveLength(130);
  });

  it("derives a stable positive version that changes with the content", () => {
    const a = contentVersion("number=+911\nwindow=60");
    expect(a).toBe(contentVersion("number=+911\nwindow=60"));
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(2 ** 31);
    expect(contentVersion("number=+911\nwindow=61")).not.toBe(a);
  });
});

describe("trusted-contact visibility", () => {
  it("shows an emergency only after it escalated to the contact", () => {
    expect(isVisibleToTrustedContact({ severity: "EMERGENCY", currentEscalationTier: "TIER_2_CAREGIVER" })).toBe(false);
    expect(isVisibleToTrustedContact({ severity: "EMERGENCY", currentEscalationTier: "TIER_3_TRUSTED_CONTACT" })).toBe(true);
    expect(isVisibleToTrustedContact({ severity: "CRITICAL", currentEscalationTier: "TIER_4_EMERGENCY_SERVICES" })).toBe(true);
    expect(isVisibleToTrustedContact({ severity: "WARNING", currentEscalationTier: "TIER_3_TRUSTED_CONTACT" })).toBe(false);
  });
});
