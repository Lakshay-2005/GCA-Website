import { prisma } from "../db/prisma";
import { env } from "../config/env";
import { AppError } from "../errors/AppError";
import { assertElderAccess } from "./access.service";
import { AuditService } from "./audit.service";
import type { AuthContext } from "../types/domain";
import { renderSms } from "../integrations/sms/templates";

/** Characters a SIM900A text-mode SMS can carry safely (GSM-7 basic set, minus quote/ctrl chars). */
const GSM_SAFE = /^[A-Za-z0-9 @£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!#%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà\n]*$/;
export const DEVICE_SMS_MAX = 130; // firmware appends " (event N)"; keep the total under 160.

function assertDeviceKey(key: string | undefined) {
  if (!env.DEVICE_CONFIG_KEY) throw AppError.serviceUnavailable("Device config is disabled (DEVICE_CONFIG_KEY not set).");
  if (key !== env.DEVICE_CONFIG_KEY) throw AppError.unauthorized("Invalid device key.");
}

/** Text the SIM900A can send in AT text mode: GSM-safe characters only, one line, at most DEVICE_SMS_MAX. */
export function gsmText(text: string): string {
  return [...text.replace(/[\r\n]+/g, " ")]
    .filter((c) => GSM_SAFE.test(c) && c !== "\n")
    .join("")
    .trim()
    .slice(0, DEVICE_SMS_MAX);
}

/** Stable positive 31-bit hash of the config body (djb2). */
export function contentVersion(body: string): number {
  let h = 5381;
  for (let i = 0; i < body.length; i++) h = ((h * 33) ^ body.charCodeAt(i)) >>> 0;
  return (h % 2147483646) + 1;
}

export interface EmergencySettingsInput {
  caregiverAckTimeoutSec?: number | null;
  trustedContactTimeoutSec?: number | null;
  caregiverSmsTemplate?: string | null;
  trustedContactSmsTemplate?: string | null;
  deviceFallbackSmsNumber?: string | null;
  deviceFallbackSmsMessage?: string | null;
}

const SELECT = {
  caregiverAckTimeoutSec: true,
  trustedContactTimeoutSec: true,
  caregiverSmsTemplate: true,
  trustedContactSmsTemplate: true,
  deviceFallbackSmsNumber: true,
  deviceFallbackSmsMessage: true,
  deviceConfigVersion: true,
} as const;

function view(e: { [K in keyof typeof SELECT]: unknown }) {
  return {
    ...e,
    defaults: {
      caregiverAckTimeoutSec: Math.round(env.CAREGIVER_ACK_TIMEOUT_MS / 1000),
      trustedContactTimeoutSec: Math.round(env.TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS / 1000),
    },
  };
}

async function assertCanEdit(auth: AuthContext, elderId: string) {
  if (auth.role === "ADMIN") {
    if (!(await prisma.elder.findUnique({ where: { id: elderId }, select: { id: true } }))) throw AppError.notFound("Elder not found.");
    return;
  }
  await assertElderAccess(auth, elderId, ["CAREGIVER"]);
}

/** Escalation windows for an elder: per-elder override, else the env default. */
export async function escalationTimeoutsMs(elderId: string) {
  const e = await prisma.elder.findUnique({ where: { id: elderId }, select: { caregiverAckTimeoutSec: true, trustedContactTimeoutSec: true } });
  return {
    caregiverAckMs: e?.caregiverAckTimeoutSec ? e.caregiverAckTimeoutSec * 1000 : env.CAREGIVER_ACK_TIMEOUT_MS,
    trustedContactMs: e?.trustedContactTimeoutSec ? e.trustedContactTimeoutSec * 1000 : env.TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS,
  };
}

export const EmergencySettingsService = {
  async get(auth: AuthContext, elderId: string) {
    await assertCanEdit(auth, elderId);
    return view(await prisma.elder.findUniqueOrThrow({ where: { id: elderId }, select: SELECT }));
  },

  async update(auth: AuthContext, elderId: string, input: EmergencySettingsInput) {
    await assertCanEdit(auth, elderId);
    const msg = input.deviceFallbackSmsMessage;
    if (msg && !GSM_SAFE.test(msg)) throw AppError.validation("Wearable SMS text may only use plain letters, digits and basic punctuation (no quotes or emoji).");
    const before = await prisma.elder.findUniqueOrThrow({ where: { id: elderId }, select: SELECT });
    const deviceChanged =
      (input.deviceFallbackSmsNumber !== undefined && input.deviceFallbackSmsNumber !== before.deviceFallbackSmsNumber) ||
      (input.deviceFallbackSmsMessage !== undefined && input.deviceFallbackSmsMessage !== before.deviceFallbackSmsMessage);
    const updated = await prisma.elder.update({
      where: { id: elderId },
      data: {
        caregiverAckTimeoutSec: input.caregiverAckTimeoutSec,
        trustedContactTimeoutSec: input.trustedContactTimeoutSec,
        caregiverSmsTemplate: input.caregiverSmsTemplate,
        trustedContactSmsTemplate: input.trustedContactSmsTemplate,
        deviceFallbackSmsNumber: input.deviceFallbackSmsNumber,
        deviceFallbackSmsMessage: input.deviceFallbackSmsMessage,
        ...(deviceChanged ? { deviceConfigVersion: { increment: 1 } } : {}) },
      select: SELECT,
    });
    await AuditService.record({
      actorUserId: auth.userId,
      action: "elder.emergency_settings.update",
      resourceType: "Elder",
      resourceId: elderId,
      metadata: { fields: Object.keys(input) },
    });
    return view(updated);
  },

  /**
   * Plain-text config for the wearable (no JSON parser on the device), one `key=value` per line:
   *   v          content hash; the device rewrites flash only when it changes
   *   number     caregiver SMS number (Emergency settings, else the primary caregiver's profile phone)
   *   message    caregiver SMS text ("" = firmware default)
   *   contact    trusted-contact SMS number (primary trusted contact's profile phone)
   *   contactmsg trusted-contact SMS text
   *   window     seconds the caregiver has to acknowledge on the website before the contact is texted
   * Unknown keys are ignored by older firmware.
   */
  async deviceConfig(deviceIdentifier: string, key: string | undefined) {
    assertDeviceKey(key);
    const device = await prisma.device.findUnique({
      where: { deviceIdentifier },
      select: {
        elder: {
          select: {
            ...SELECT,
            user: { select: { name: true } },
            caregiverRelationships: { where: { status: "ACTIVE" }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1, select: { caregiver: { select: { phone: true } } } },
            trustedContacts: {
              where: { status: "ACTIVE" },
              orderBy: [{ isPrimaryEmergencyContact: "desc" }, { createdAt: "asc" }],
              take: 1,
              select: { contactUser: { select: { phone: true } } },
            },
          },
        },
      },
    });
    if (!device) throw AppError.notFound("Unknown device.");
    const e = device.elder;
    const e164 = (v: string | null | undefined) => (v && /^\+[1-9]\d{7,14}$/.test(v.replace(/[\s-]/g, "")) ? v.replace(/[\s-]/g, "") : "");
    const number = e164(e?.deviceFallbackSmsNumber) || e164(e?.caregiverRelationships[0]?.caregiver.phone);
    const contact = e164(e?.trustedContacts[0]?.contactUser.phone);
    const elderName = e?.user.name ?? "your elder";
    const contactMsg = gsmText(
      e?.trustedContactSmsTemplate?.trim()
        ? renderSms("TRUSTED_CONTACT_ESCALATION", { alertType: "FALL", elderName, reference: "", customTemplate: e.trustedContactSmsTemplate })
        : `GCA ESCALATION: possible fall for ${elderName.split(/\s+/)[0]}. The caregiver has not responded. Please check on them now.`,
    );
    const windowSec = e?.caregiverAckTimeoutSec ?? Math.round(env.CAREGIVER_ACK_TIMEOUT_MS / 1000);
    const body = [
      `number=${number}`,
      `message=${gsmText(e?.deviceFallbackSmsMessage ?? "")}`,
      `contact=${contact}`,
      `contactmsg=${contactMsg}`,
      `window=${windowSec}`,
    ].join("\n");
    return `v=${contentVersion(body)}\n${body}\n`;
  },

  /**
   * Whether the website has handled a fall the wearable reported, so the device knows whether to
   * text the trusted contact when the caregiver window ends. `state=acked|open|unknown`.
   */
  async deviceEventState(deviceIdentifier: string, seq: number, key: string | undefined) {
    assertDeviceKey(key);
    const device = await prisma.device.findUnique({ where: { deviceIdentifier }, select: { id: true, fallSeqEpoch: true } });
    if (!device) throw AppError.notFound("Unknown device.");
    const alert = await prisma.alert.findFirst({
      where: { deviceId: device.id, type: "FALL", sourceEventId: { in: [`fall-seq:${device.fallSeqEpoch}:${seq}`] } },
      orderBy: { detectedAt: "desc" },
      select: { status: true, acknowledgedAt: true },
    });
    if (!alert) return "state=unknown\n";
    const handled = alert.acknowledgedAt != null || ["ACKNOWLEDGED", "RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(alert.status);
    return `state=${handled ? "acked" : "open"}\n`;
  },
};
