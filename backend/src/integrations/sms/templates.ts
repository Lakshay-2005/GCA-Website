import type { AlertType } from "@prisma/client";
import type { SmsPurpose } from "./sms.provider";

/**
 * SMS bodies. In India each body must match a DLT-registered template exactly,
 * with {#var#} placeholders filled. The registered templates are documented in
 * docs/SMS_AND_ESCALATION.md — change both together or delivery fails with
 * DLT_TEMPLATE_DOES_NOT_MATCH.
 *
 * Messages are deliberately short and contain no vitals or medical details.
 */
const EVENT_LABEL: Record<AlertType, string> = {
  FALL: "possible fall",
  SOS: "SOS request",
  DEVICE_OFFLINE: "device offline",
  TELEMETRY_STALE: "telemetry delay",
  HEALTH_ANOMALY: "health alert",
  MEDICATION_MISSED: "missed medication",
  SYSTEM: "system alert",
};

/** First name only, letters/spaces, bounded — DLT variables are limited to 30 characters. */
function safeName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first.replace(/[^\p{L} .'-]/gu, "").slice(0, 30) || "your elder";
}

export function renderSms(
  purpose: SmsPurpose,
  input: { alertType: AlertType; elderName: string; reference: string; customTemplate?: string | null },
): string {
  const label = EVENT_LABEL[input.alertType];
  const ref = input.reference.slice(0, 8).toUpperCase();
  // Caregiver-edited text (Emergency settings). With Exotel/DLT it must match a registered template.
  if (input.customTemplate?.trim()) {
    return input.customTemplate
      .replace(/\{elder\}/g, safeName(input.elderName))
      .replace(/\{event\}/g, label)
      .replace(/\{ref\}/g, ref)
      .slice(0, 480);
  }
  if (purpose === "CAREGIVER_ALERT") {
    return `GCA ALERT: ${label} for ${safeName(input.elderName)}. Open the GCA app now to acknowledge. Ref ${ref}`;
  }
  return `GCA ESCALATION: ${label} for ${safeName(input.elderName)} was not acknowledged by the caregiver. Open the GCA app or call them. Ref ${ref}`;
}
