import { describe, expect, it } from "vitest";
import { computeElderStatus } from "@/lib/elderStatus";
import { tokenStore } from "@/lib/auth/tokenStore";
import type { Alert, LatestVitals } from "@/types/api";

const vitals = (over: Partial<LatestVitals> = {}): LatestVitals => ({
  heartRate: 72,
  spo2: 97,
  fallStatus: false,
  wifiRssi: -60,
  timestamp: new Date().toISOString(),
  freshness: "ONLINE",
  ...over,
});
const alert = (severity: Alert["severity"]): Alert =>
  ({ id: severity, severity, type: "SYSTEM", status: "NOTIFIED", elderId: "e", deviceId: null, currentEscalationTier: "TIER_2_CAREGIVER", detectedAt: "", acknowledgedAt: null, resolvedAt: null, resolutionNote: null }) as Alert;

describe("computeElderStatus", () => {
  it("never reassures when there is no device or no data", () => {
    expect(computeElderStatus({ activeAlerts: [], telemetry: null }).tone).toBe("unknown");
    expect(computeElderStatus({ activeAlerts: [], telemetry: vitals({ freshness: "NO_DATA", timestamp: null }) }).tone).toBe("unknown");
    expect(computeElderStatus({ activeAlerts: [], telemetry: vitals({ freshness: "OFFLINE" }) }).tone).toBe("unknown");
    expect(computeElderStatus({ activeAlerts: [], telemetry: vitals({ freshness: "STALE" }) }).tone).toBe("attention");
  });

  it("does not ignore critical/warning alerts just because no emergency is open", () => {
    expect(computeElderStatus({ activeAlerts: [alert("CRITICAL")], telemetry: vitals() }).tone).toBe("attention");
  });

  it("puts an open emergency first", () => {
    expect(computeElderStatus({ activeAlerts: [alert("EMERGENCY")], telemetry: null }).tone).toBe("emergency");
  });

  it("states facts in the best case and flags simulated data", () => {
    const ok = computeElderStatus({ activeAlerts: [], telemetry: vitals() });
    expect(ok.tone).toBe("ok");
    expect(ok.title).not.toMatch(/safe/i);
    expect(computeElderStatus({ activeAlerts: [], telemetry: vitals({ simulated: true }) }).detail).toMatch(/SIMULATED/);
  });
});

describe("tokenStore", () => {
  it("keeps the access token in memory only and clears legacy storage", () => {
    window.localStorage.setItem("gca.accessToken", "legacy");
    tokenStore.setTokens("access-1", "refresh-1");
    expect(tokenStore.getAccessToken()).toBe("access-1");
    expect(window.localStorage.getItem("gca.accessToken")).toBeNull();
    expect(window.localStorage.getItem("gca.refreshToken")).toBe("refresh-1");
    tokenStore.clear();
    expect(tokenStore.getAccessToken()).toBeNull();
    expect(tokenStore.getRefreshToken()).toBeNull();
  });
});
