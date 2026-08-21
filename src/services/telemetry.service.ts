import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess, hasConsent } from "./access.service";
import { AlertService } from "./alert.service";
import { emitToElderWatchers } from "../realtime/socket";
import { env } from "../config/env";
import type { AuthContext, NormalizedTelemetry } from "../types/domain";
import type { DeviceFreshness } from "../types/domain";

/** Derives device online/stale/offline state from telemetry recency (docs/16 §22, docs/12 §12). */
export function deriveDeviceFreshness(lastTelemetryAt: Date | null): DeviceFreshness {
  if (!lastTelemetryAt) return "OFFLINE";
  const ageMs = Date.now() - lastTelemetryAt.getTime();
  if (ageMs <= env.DEVICE_STALE_THRESHOLD_MS) return "ONLINE";
  if (ageMs <= env.DEVICE_OFFLINE_THRESHOLD_MS) return "STALE";
  return "OFFLINE";
}

async function assertVitalsAccess(auth: AuthContext, elderId: string) {
  const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
  if (access.relation === "TRUSTED_CONTACT") {
    const granted = await hasConsent(elderId, auth.userId, "HEART_RATE");
    if (!granted) {
      throw AppError.forbidden("Access to this elder's vitals has not been granted.");
    }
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
    };
  },

  async getHistoricalVitals(
    auth: AuthContext,
    elderId: string,
    params: { from?: Date; to?: Date; page: number; limit: number },
  ) {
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
      return { sourceStatus: "NOT_CONFIGURED", lastTelemetryAt: null, freshness: "OFFLINE" as DeviceFreshness, deviceId: null };
    }

    return {
      sourceStatus: device.telemetrySource ? "CONFIGURED" : "NOT_CONFIGURED",
      lastTelemetryAt: device.lastTelemetryAt,
      freshness: deriveDeviceFreshness(device.lastTelemetryAt),
      deviceId: device.id,
    };
  },

  /** Records normalized telemetry for a device and refreshes its cached "latest" snapshot. */
  async recordReading(deviceId: string, elderId: string, telemetry: { heartRate: number | null; spo2: number | null; fallStatus: boolean; wifiRssi: number | null; recordedAt: Date }) {
    await prisma.$transaction([
      prisma.telemetryReading.create({
        data: {
          deviceId,
          elderId,
          heartRate: telemetry.heartRate,
          spo2: telemetry.spo2,
          fallStatus: telemetry.fallStatus,
          wifiRssi: telemetry.wifiRssi,
          recordedAt: telemetry.recordedAt,
        },
      }),
      prisma.device.update({
        where: { id: deviceId },
        data: {
          lastHeartRate: telemetry.heartRate,
          lastSpo2: telemetry.spo2,
          lastFallStatus: telemetry.fallStatus,
          lastWifiRssi: telemetry.wifiRssi,
          lastTelemetryAt: telemetry.recordedAt,
          status: "ACTIVE",
        },
      }),
    ]);
  },

  /**
   * Applies one normalized telemetry sample end-to-end: persists it, emits the
   * realtime event, and raises a FALL alert when reported. This is the single
   * ingestion path shared by the ThingSpeak/mock polling job and the
   * development "simulate telemetry" endpoint (docs/16 §13, §20), so the two
   * can never drift apart in behavior.
   */
  async ingest(device: { id: string; elderId: string }, telemetry: NormalizedTelemetry) {
    const recordedAt = new Date(telemetry.timestamp);
    await this.recordReading(device.id, device.elderId, {
      heartRate: telemetry.heartRate,
      spo2: telemetry.spo2,
      fallStatus: telemetry.fallStatus,
      wifiRssi: telemetry.wifiRssi,
      recordedAt,
    });

    emitToElderWatchers(device.elderId, "telemetry.updated", {
      elderId: device.elderId,
      deviceId: device.id,
      heartRate: telemetry.heartRate,
      spo2: telemetry.spo2,
      fallStatus: telemetry.fallStatus,
      wifiRssi: telemetry.wifiRssi,
      timestamp: telemetry.timestamp,
      freshness: deriveDeviceFreshness(recordedAt),
    });

    // Current-prototype fall signal → GCA emergency alert (docs/14 §7-8; final
    // fall-detection algorithm is out of scope and owned by the algorithm team).
    if (telemetry.fallStatus) {
      await AlertService.createAlert({
        elderId: device.elderId,
        deviceId: device.id,
        type: "FALL",
        severity: "EMERGENCY",
        triggerSource: "HARDWARE_FALL",
        sensorSnapshot: telemetry as never,
        dedupeKey: `FALL:${device.elderId}`,
      });
    }
  },
};
