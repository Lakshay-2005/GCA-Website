import type { Alert, LatestVitals } from "@/types/api";

export type ElderStatusTone = "emergency" | "attention" | "unknown" | "ok";

export interface ElderStatus {
  tone: ElderStatusTone;
  title: string;
  detail: string;
}

/**
 * What the elder home banner may claim. The absence of emergency alerts is not
 * evidence that the person is fine: if the wearable is missing, has never
 * reported, or its data is stale/offline, the banner says that monitoring is
 * not current instead of showing a reassuring message. Even the best case only
 * states facts ("no open alerts, wearable reporting") — never "you are safe".
 */
export function computeElderStatus(input: { activeAlerts: Alert[]; telemetry: LatestVitals | null }): ElderStatus {
  const open = input.activeAlerts;
  const emergencies = open.filter((a) => a.severity === "EMERGENCY");
  if (emergencies.length) {
    return {
      tone: "emergency",
      title: "Emergency alert active",
      detail: "Your caregiver is being alerted. If you need urgent medical help, call 112.",
    };
  }

  const important = open.filter((a) => a.severity === "CRITICAL" || a.severity === "WARNING");
  const t = input.telemetry;

  if (!t) {
    return { tone: "unknown", title: "No wearable connected", detail: "Fall detection and heart readings are not available until a device is set up." };
  }
  if (t.freshness === "NO_DATA") {
    return { tone: "unknown", title: "Wearable has not sent data yet", detail: "Readings and fall detection will appear once the device connects." };
  }
  if (t.freshness === "OFFLINE") {
    return { tone: "unknown", title: "Wearable is offline", detail: "Fall detection through the wearable is not working right now. Check that it is charged and near Wi-Fi." };
  }
  if (t.freshness === "STALE") {
    return { tone: "attention", title: "Wearable data is delayed", detail: "The latest readings may be out of date." };
  }
  if (important.length) {
    return {
      tone: "attention",
      title: important.length === 1 ? "1 alert needs attention" : `${important.length} alerts need attention`,
      detail: "Your caregiver can see these alerts.",
    };
  }
  return {
    tone: "ok",
    title: "No open alerts",
    detail: t.simulated ? "Showing SIMULATED test data, not a real sensor." : "Your wearable is reporting normally.",
  };
}
