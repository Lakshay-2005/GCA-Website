import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess, hasConsent } from "./access.service";
import { AlertService } from "./alert.service";
import { addTimelineEvent } from "./alertTimeline";
import { emitTelemetry } from "../realtime/socket";
import { env } from "../config/env";
import { logger } from "../utils/logger";
import type { AuthContext, DeviceFreshness, NormalizedTelemetry } from "../types/domain";

/**
 * Device freshness from the timestamp of the newest reading actually received
 * (never from whether the polling worker is running). NO_DATA = the device has
 * never reported.
 */
export function deriveDeviceFreshness(lastTelemetryAt: Date | null, now = Date.now()): DeviceFreshness {
  if (!lastTelemetryAt) return "NO_DATA";
  const ageMs = now - lastTelemetryAt.getTime();
  if (ageMs <= env.DEVICE_STALE_THRESHOLD_MS) return "ONLINE";
  if (ageMs <= env.DEVICE_OFFLINE_THRESHOLD_MS) return "STALE";
  return "OFFLINE";
}

export interface FallTrackingState {
  lastFallStatus: boolean | null;
  lastFallEventSeq: number | null;
  fallSeqEpoch: number;
}

/**
 * Decides whether a telemetry sample represents a NEW fall incident.
 *
 * - Firmware that reports an event sequence number (field5): each distinct
 *   sequence is one incident, so a held/latched flag uploaded repeatedly maps to
 *   one alert, while a second genuine fall (new sequence) always creates a new
 *   alert — there is no time-window suppression.
 * - Legacy firmware (field3 only): a rising edge 0→1 starts an incident; a
 *   continuous run of 1s is the same incident.
 */
export function classifyFallSample(
  prev: FallTrackingState,
  t: NormalizedTelemetry,
): { isNew: boolean; sourceEventId: string; epoch: number; sequenceRestarted: boolean } | null {
  if (!t.fallStatus) return null;
  if (t.fallEventSeq != null) {
    // A sequence number lower than the last one seen means the firmware counter restarted
    // (EEPROM erased, board replaced). Start a new epoch so old event ids are never reused.
    const sequenceRestarted = prev.lastFallEventSeq != null && t.fallEventSeq < prev.lastFallEventSeq;
    const epoch = sequenceRestarted ? prev.fallSeqEpoch + 1 : prev.fallSeqEpoch;
    const space = t.simulated ? "sim-seq" : "fall-seq";
    return {
      isNew: sequenceRestarted || prev.lastFallEventSeq !== t.fallEventSeq,
      sourceEventId: `${space}:${epoch}:${t.fallEventSeq}`,
      epoch,
      sequenceRestarted,
    };
  }
  const identity = t.entryId != null ? `ts-entry:${t.entryId}` : `sim:${t.timestamp}`;
  return { isNew: prev.lastFallStatus !== true, sourceEventId: identity, epoch: prev.fallSeqEpoch, sequenceRestarted: false };
}

async function assertVitalsAccess(auth: AuthContext, elderId: string) {
  const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
  if (access.relation === "TRUSTED_CONTACT" && !(await hasConsent(elderId, auth.userId, "HEART_RATE"))) {
    throw AppError.forbidden("Access to this elder's vitals has not been granted.");
  }
  return access;
}

export const TelemetryService = {
  async getLatestVitals(auth: AuthContext, elderId: string) {
    await assertVitalsAccess(auth, elderId);

    const device = await prisma.device.findFirst({ where: { elderId, status: { not: "DISABLED" } } });
    if (!device) {
      throw AppError.telemetryUnavailable("No device is currently registered for this elder.");
    }

    return {
      heartRate: device.lastHeartRate,
      spo2: device.lastSpo2,
      fallStatus: device.lastFallStatus ?? false,
      wifiRssi: device.lastWifiRssi,
      timestamp: device.lastTelemetryAt,
      freshness: deriveDeviceFreshness(device.lastTelemetryAt),
      simulated: device.lastTelemetrySimulated,
    };
  },

  async getHistoricalVitals(auth: AuthContext, elderId: string, params: { from?: Date; to?: Date; page: number; limit: number }) {
    await assertVitalsAccess(auth, elderId);

    const where = {
      elderId,
      ...(params.from || params.to
        ? { recordedAt: { ...(params.from ? { gte: params.from } : {}), ...(params.to ? { lte: params.to } : {}) } }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.telemetryReading.findMany({
        where,
        orderBy: { recordedAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        select: { id: true, heartRate: true, spo2: true, fallStatus: true, wifiRssi: true, recordedAt: true, receivedAt: true, simulated: true },
      }),
      prisma.telemetryReading.count({ where }),
    ]);

    return { items, total };
  },

  async getTelemetryStatus(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);

    const device = await prisma.device.findFirst({
      where: { elderId, status: { not: "DISABLED" } },
      include: { telemetrySource: true },
    });

    if (!device) {
      return { sourceStatus: "NOT_CONFIGURED", lastTelemetryAt: null, freshness: "NO_DATA" as DeviceFreshness, deviceId: null, telemetryMode: env.TELEMETRY_MODE };
    }

    return {
      sourceStatus: device.telemetrySource ? "CONFIGURED" : "NOT_CONFIGURED",
      lastPollStatus: device.telemetrySource?.lastPollStatus ?? null,
      lastPolledAt: device.telemetrySource?.lastPolledAt ?? null,
      lastTelemetryAt: device.lastTelemetryAt,
      freshness: deriveDeviceFreshness(device.lastTelemetryAt),
      simulated: device.lastTelemetrySimulated,
      deviceId: device.id,
      telemetryMode: env.TELEMETRY_MODE,
    };
  },

  /**
   * Applies one normalized sample end-to-end. Shared by the polling job and the
   * development simulate endpoint so the two cannot drift.
   *
   * - Idempotent per ThingSpeak entry (unique deviceId+sourceEntryId).
   * - Never lets an older sample overwrite the cached "latest" reading.
   * - Raises a FALL alert only for a new incident (see classifyFallSample).
   */
  async ingest(device: { id: string; elderId: string }, telemetry: NormalizedTelemetry, opts: { firstSync?: boolean } = {}) {
    const recordedAt = new Date(telemetry.timestamp);
    if (Number.isNaN(recordedAt.getTime())) return { stored: false as const };
    const simulated = Boolean(telemetry.simulated);

    const before = await prisma.device.findUnique({
      where: { id: device.id },
      select: { lastFallStatus: true, lastFallEventSeq: true, fallSeqEpoch: true, lastTelemetryAt: true },
    });
    if (!before) return { stored: false as const };

    try {
      await prisma.telemetryReading.create({
        data: {
          deviceId: device.id,
          elderId: device.elderId,
          heartRate: telemetry.heartRate,
          spo2: telemetry.spo2,
          fallStatus: telemetry.fallStatus,
          wifiRssi: telemetry.wifiRssi,
          recordedAt,
          sourceEntryId: telemetry.entryId ?? null,
          fallEventSeq: telemetry.fallEventSeq ?? null,
          simulated,
          accelDynG: telemetry.accelDynG ?? null,
          signalQuality: telemetry.signalQuality ?? null,
          offWrist: telemetry.offWrist ?? null,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { stored: false as const }; // already ingested
      throw err;
    }

    // Conditional update: only a strictly newer sample may replace the cached latest values.
    const newer = await prisma.device.updateMany({
      where: { id: device.id, OR: [{ lastTelemetryAt: null }, { lastTelemetryAt: { lt: recordedAt } }] },
      data: {
        lastHeartRate: telemetry.heartRate,
        lastSpo2: telemetry.spo2,
        lastFallStatus: telemetry.fallStatus,
        lastWifiRssi: telemetry.wifiRssi,
        lastTelemetryAt: recordedAt,
        lastTelemetrySimulated: simulated,
        ...(telemetry.fallEventSeq != null ? { lastFallEventSeq: telemetry.fallEventSeq } : {}),
      },
    });

    if (newer.count === 1) {
      await prisma.device.updateMany({ where: { id: device.id, status: { in: ["REGISTERED", "STALE", "OFFLINE"] } }, data: { status: "ACTIVE" } });
      emitTelemetry(device.elderId, {
        elderId: device.elderId,
        deviceId: device.id,
        heartRate: telemetry.heartRate,
        spo2: telemetry.spo2,
        fallStatus: telemetry.fallStatus,
        wifiRssi: telemetry.wifiRssi,
        timestamp: telemetry.timestamp,
        freshness: deriveDeviceFreshness(recordedAt),
        simulated,
      });
    }

    const fall = classifyFallSample(
      { lastFallStatus: before.lastFallStatus, lastFallEventSeq: before.lastFallEventSeq, fallSeqEpoch: before.fallSeqEpoch },
      telemetry,
    );
    if (fall?.sequenceRestarted) {
      await prisma.device.updateMany({ where: { id: device.id, fallSeqEpoch: before.fallSeqEpoch }, data: { fallSeqEpoch: fall.epoch, lastFallEventSeq: telemetry.fallEventSeq } });
      logger.warn({ deviceId: device.id, epoch: fall.epoch }, "Firmware fall sequence restarted; new epoch");
    }
    if (!fall?.isNew) return { stored: true as const, newer: newer.count === 1 };

    const ageMs = Date.now() - recordedAt.getTime();
    if (opts.firstSync && ageMs > env.DEVICE_OFFLINE_THRESHOLD_MS) {
      // First contact with a channel whose latest entry is an old fall flag: record, don't page anyone.
      logger.info({ deviceId: device.id, ageMs }, "Ignoring historical fall flag on first sync");
      return { stored: true as const, newer: newer.count === 1 };
    }

    const late = ageMs > env.DEVICE_STALE_THRESHOLD_MS;
    const alert = await AlertService.createAlert({
      elderId: device.elderId,
      deviceId: device.id,
      type: "FALL",
      severity: "EMERGENCY",
      triggerSource: "HARDWARE_FALL",
      sourceEventId: fall.sourceEventId,
      detectedAt: recordedAt,
      sensorSnapshot: {
        heartRate: telemetry.heartRate,
        spo2: telemetry.spo2,
        wifiRssi: telemetry.wifiRssi,
        entryId: telemetry.entryId ?? null,
        fallEventSeq: telemetry.fallEventSeq ?? null,
        simulated,
      },
      timelineNote: simulated
        ? "SIMULATED fall injected for testing (not a real sensor event)."
        : late
          ? `Possible fall reported by the wearable (reported ${Math.round(ageMs / 1000)}s after detection).`
          : "Possible fall reported by the wearable.",
    });

    if (telemetry.fallbackSmsStatus && telemetry.fallbackSmsStatus > 0) {
      await addTimelineEvent(
        alert.id,
        "DEVICE_FALLBACK_SMS_REPORTED",
        telemetry.fallbackSmsStatus === 1
          ? "The wearable texted the caregiver from its SIM card (accepted by the modem; handset delivery not confirmed)."
          : "The wearable could not send its SMS to the caregiver (SIM card or network problem).",
      );
    }
    return { stored: true as const, newer: newer.count === 1, alertId: alert.id };
  },
};
