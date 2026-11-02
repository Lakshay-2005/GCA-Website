import { prisma } from "../db/prisma";
import { env } from "../config/env";
import { AppError } from "../errors/AppError";
import { assertElderAccess } from "./access.service";
import { AuditService } from "./audit.service";
import type { AuthContext } from "../types/domain";

/** Characters a SIM900A text-mode SMS can carry safely (GSM-7 basic set, minus quote/ctrl chars). */
const GSM_SAFE = /^[A-Za-z0-9 @£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!#%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà\n]*$/;
export const DEVICE_SMS_MAX = 130; // firmware appends " (event N)"; keep the total under 160.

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
   * Plain-text config for the wearable (no JSON parser on the device):
   *   v=<version>\nnumber=<E.164 or empty>\nmessage=<text or empty>\n
   * Empty values mean "keep the value compiled into the firmware".
   */
  async deviceConfig(deviceIdentifier: string, key: string | undefined) {
    if (!env.DEVICE_CONFIG_KEY) throw AppError.serviceUnavailable("Device config is disabled (DEVICE_CONFIG_KEY not set).");
    if (key !== env.DEVICE_CONFIG_KEY) throw AppError.unauthorized("Invalid device key.");
    const device = await prisma.device.findUnique({ where: { deviceIdentifier }, select: { elder: { select: SELECT } } });
    if (!device) throw AppError.notFound("Unknown device.");
    const e = device.elder;
    return `v=${e?.deviceConfigVersion ?? 0}\nnumber=${e?.deviceFallbackSmsNumber ?? ""}\nmessage=${(e?.deviceFallbackSmsMessage ?? "").replace(/\n/g, " ")}\n`;
  },
};
