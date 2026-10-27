import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess } from "./access.service";
import { deriveDeviceFreshness, TelemetryService } from "./telemetry.service";
import { AuditService } from "./audit.service";
import { emitDeviceEvent } from "../realtime/socket";
import { env } from "../config/env";
import type { AuthContext, NormalizedTelemetry } from "../types/domain";

function deviceView(device: {
  id: string;
  deviceIdentifier: string;
  status: string;
  elderId: string | null;
  firmwareVersion: string | null;
  lastTelemetryAt: Date | null;
  lastWifiRssi: number | null;
  lastTelemetrySimulated?: boolean;
}) {
  return {
    id: device.id,
    deviceIdentifier: device.deviceIdentifier,
    status: device.status,
    elderId: device.elderId,
    firmwareVersion: device.firmwareVersion,
    lastTelemetryAt: device.lastTelemetryAt,
    lastWifiRssi: device.lastWifiRssi,
    freshness: deriveDeviceFreshness(device.lastTelemetryAt),
    lastTelemetrySimulated: device.lastTelemetrySimulated ?? false,
    telemetryMode: env.TELEMETRY_MODE,
  };
}

/** Device registration/assignment is restricted to Caregivers (docs/03 §6 Permission Matrix). */
export const DeviceService = {
  async list(auth: AuthContext) {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can view device infrastructure.");

    const elderIds = (
      await prisma.caregiverRelationship.findMany({ where: { caregiverId: auth.userId, status: "ACTIVE" }, select: { elderId: true } })
    ).map((r) => r.elderId);

    const devices = await prisma.device.findMany({
      where: { OR: [{ registeredByUserId: auth.userId }, { elderId: { in: elderIds } }] },
      orderBy: { createdAt: "desc" },
    });

    return devices.map(deviceView);
  },

  async get(auth: AuthContext, deviceId: string) {
    const device = await prisma.device.findUnique({ where: { id: deviceId }, include: { telemetrySource: true } });
    if (!device) throw AppError.notFound("Device not found.");

    if (device.elderId) {
      await assertElderAccess(auth, device.elderId, ["SELF", "CAREGIVER"]);
    } else if (auth.role !== "CAREGIVER") {
      throw AppError.forbidden("Only caregivers can view unassigned devices.");
    }

    return {
      ...deviceView(device),
      // The read key is write-only; only whether one is configured is exposed.
      telemetrySource: device.telemetrySource
        ? {
            type: device.telemetrySource.type,
            channelId: device.telemetrySource.channelId,
            hasReadApiKey: Boolean(device.telemetrySource.readApiKey),
            lastPolledAt: device.telemetrySource.lastPolledAt,
            lastPollStatus: device.telemetrySource.lastPollStatus,
            lastPollError: device.telemetrySource.lastPollError,
            consecutiveFailures: device.telemetrySource.consecutiveFailures,
            lastEntryId: device.telemetrySource.lastEntryId,
          }
        : null,
    };
  },

  async register(auth: AuthContext, input: { deviceIdentifier: string; firmwareVersion?: string }) {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can register devices.");

    const existing = await prisma.device.findUnique({ where: { deviceIdentifier: input.deviceIdentifier } });
    if (existing) throw AppError.conflict("A device with this identifier is already registered.");

    const device = await prisma.device.create({
      data: {
        deviceIdentifier: input.deviceIdentifier,
        firmwareVersion: input.firmwareVersion,
        registeredByUserId: auth.userId,
        status: "REGISTERED",
      },
    });

    await AuditService.record({ actorUserId: auth.userId, action: "device.register", resourceType: "Device", resourceId: device.id });

    return deviceView(device);
  },

  async assign(auth: AuthContext, deviceId: string, input: { elderId: string; telemetrySource: { type: "THINGSPEAK"; channelId: string; readApiKey?: string } }) {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can assign devices.");
    await assertElderAccess(auth, input.elderId, ["CAREGIVER"]);
    return this.assignCore(auth.userId, deviceId, input);
  },

  /** Assignment without the caller check — used by the caregiver path above and by admins (AdminService). */
  async assignCore(actorUserId: string, deviceId: string, input: { elderId: string; telemetrySource: { type: "THINGSPEAK"; channelId: string; readApiKey?: string } }) {
    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound("Device not found.");
    if (device.elderId && device.elderId !== input.elderId) {
      throw AppError.conflict("This device is already assigned to a different elder.");
    }

    const existingActiveDevice = await prisma.device.findFirst({ where: { elderId: input.elderId, status: { not: "DISABLED" }, id: { not: deviceId } } });
    if (existingActiveDevice) {
      throw AppError.conflict("This elder already has an active device assigned. Unassign it first.");
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Status stays REGISTERED until real telemetry arrives; freshness is derived from data, not assignment.
      const existing = await tx.telemetrySource.findUnique({ where: { deviceId } });
      const channelChanged = existing?.channelId !== input.telemetrySource.channelId;
      const d = await tx.device.update({
        where: { id: deviceId },
        data: {
          elderId: input.elderId,
          status: device.lastTelemetryAt ? "ACTIVE" : "REGISTERED",
          // A new channel means a new firmware sequence space.
          ...(channelChanged && existing ? { fallSeqEpoch: { increment: 1 }, lastFallEventSeq: null, lastFallStatus: null } : {}),
        },
      });
      await tx.telemetrySource.upsert({
        where: { deviceId },
        update: {
          type: input.telemetrySource.type,
          channelId: input.telemetrySource.channelId,
          ...(input.telemetrySource.readApiKey ? { readApiKey: input.telemetrySource.readApiKey } : {}),
          // A different channel has its own entry_id sequence; start a fresh baseline.
          ...(channelChanged ? { lastEntryId: null, lastPollStatus: null, lastPollError: null, consecutiveFailures: 0 } : {}),
        },
        create: { deviceId, type: input.telemetrySource.type, channelId: input.telemetrySource.channelId, readApiKey: input.telemetrySource.readApiKey },
      });
      return d;
    });

    await AuditService.record({
      actorUserId,
      action: "device.assign",
      resourceType: "Device",
      resourceId: deviceId,
      metadata: { elderId: input.elderId, channelId: input.telemetrySource.channelId, readApiKeyChanged: Boolean(input.telemetrySource.readApiKey) },
    });

    emitDeviceEvent(input.elderId, "device.updated", deviceView(updated));
    return deviceView(updated);
  },

  async unassign(auth: AuthContext, deviceId: string) {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can unassign devices.");

    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound("Device not found.");
    if (device.elderId) {
      await assertElderAccess(auth, device.elderId, ["CAREGIVER"]);
    }

    const updated = await prisma.device.update({ where: { id: deviceId }, data: { elderId: null, status: "REGISTERED" } });

    await AuditService.record({ actorUserId: auth.userId, action: "device.unassign", resourceType: "Device", resourceId: deviceId });

    if (device.elderId) emitDeviceEvent(device.elderId, "device.updated", deviceView(updated));
    return deviceView(updated);
  },

  async status(auth: AuthContext, deviceId: string) {
    return this.get(auth, deviceId);
  },

  async update(auth: AuthContext, deviceId: string, input: { firmwareVersion?: string }) {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can edit device metadata.");

    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound("Device not found.");
    if (device.elderId) {
      await assertElderAccess(auth, device.elderId, ["CAREGIVER"]);
    } else if (device.registeredByUserId !== auth.userId) {
      throw AppError.forbidden("Only the registering caregiver can edit this device.");
    }

    const updated = await prisma.device.update({ where: { id: deviceId }, data: { firmwareVersion: input.firmwareVersion } });
    await AuditService.record({ actorUserId: auth.userId, action: "device.update", resourceType: "Device", resourceId: deviceId });

    if (device.elderId) emitDeviceEvent(device.elderId, "device.updated", deviceView(updated));
    return deviceView(updated);
  },

  /** Manual enable/disable (docs/13 §24) — independent of the automatic ACTIVE/STALE/OFFLINE freshness states. */
  async setStatus(auth: AuthContext, deviceId: string, status: "ACTIVE" | "DISABLED") {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can change device status.");

    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound("Device not found.");
    if (device.elderId) {
      await assertElderAccess(auth, device.elderId, ["CAREGIVER"]);
    } else if (device.registeredByUserId !== auth.userId) {
      throw AppError.forbidden("Only the registering caregiver can change this device's status.");
    }

    const nextStatus = status === "DISABLED" ? "DISABLED" : device.elderId ? "ACTIVE" : "REGISTERED";
    const updated = await prisma.device.update({ where: { id: deviceId }, data: { status: nextStatus } });

    await AuditService.record({
      actorUserId: auth.userId,
      action: status === "DISABLED" ? "device.disable" : "device.enable",
      resourceType: "Device",
      resourceId: deviceId,
    });

    if (device.elderId) emitDeviceEvent(device.elderId, "device.updated", deviceView(updated));
    return deviceView(updated);
  },

  /**
   * Deregisters a device. Devices that have ever collected telemetry or
   * generated alerts are never hard-deleted (docs/17 §37 — data deletion must
   * not destroy audit/health history); use `setStatus("DISABLED")` for those.
   * Only a never-assigned, history-free registration can be fully removed.
   */
  async remove(auth: AuthContext, deviceId: string) {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can remove devices.");

    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound("Device not found.");
    if (device.registeredByUserId !== auth.userId) {
      throw AppError.forbidden("Only the registering caregiver can remove this device.");
    }
    if (device.elderId) {
      throw AppError.conflict("Unassign this device from its elder before deleting it.");
    }

    const [readingCount, alertCount] = await Promise.all([
      prisma.telemetryReading.count({ where: { deviceId } }),
      prisma.alert.count({ where: { deviceId } }),
    ]);
    if (readingCount > 0 || alertCount > 0) {
      throw AppError.conflict("This device has telemetry or alert history and cannot be deleted. Disable it instead.");
    }

    await prisma.device.delete({ where: { id: deviceId } });
    await AuditService.record({ actorUserId: auth.userId, action: "device.remove", resourceType: "Device", resourceId: deviceId });
    return { id: deviceId, deleted: true };
  },

  /**
   * Development-only: applies a hand-picked telemetry sample through the same
   * ingestion path the polling job uses (`TelemetryService.ingest`), so a
   * caregiver can exercise the dashboard/alert/escalation pipeline on demand
   * without waiting for the mock provider's random walk or having hardware
   * attached. Disabled outside `TELEMETRY_MODE=mock` (docs/16 §20).
   */
  async simulate(auth: AuthContext, deviceId: string, input: { heartRate?: number; spo2?: number; fallStatus?: boolean; wifiRssi?: number }) {
    if (env.TELEMETRY_MODE !== "mock") {
      throw AppError.forbidden("Telemetry simulation is only available while TELEMETRY_MODE=mock.");
    }
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can simulate telemetry.");

    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound("Device not found.");
    if (!device.elderId) throw AppError.conflict("Assign this device to an elder before simulating telemetry.");
    await assertElderAccess(auth, device.elderId, ["CAREGIVER"]);

    const fallStatus = input.fallStatus ?? false;
    const telemetry: NormalizedTelemetry = {
      heartRate: input.heartRate ?? device.lastHeartRate,
      spo2: input.spo2 ?? device.lastSpo2,
      fallStatus,
      wifiRssi: input.wifiRssi ?? device.lastWifiRssi,
      timestamp: new Date().toISOString(),
      // Each simulated fall is its own incident, like a new firmware event sequence number.
      fallEventSeq: fallStatus ? (device.lastFallEventSeq ?? 0) + 1 : null,
      simulated: true,
    };

    await TelemetryService.ingest({ id: device.id, elderId: device.elderId }, telemetry);
    await AuditService.record({
      actorUserId: auth.userId,
      action: "device.simulateTelemetry",
      resourceType: "Device",
      resourceId: deviceId,
      metadata: telemetry as never,
    });

    return telemetry;
  },
};
