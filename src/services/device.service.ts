import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess } from "./access.service";
import { deriveDeviceFreshness } from "./telemetry.service";
import { AuditService } from "./audit.service";
import { emitToElderWatchers } from "../realtime/socket";
import type { AuthContext } from "../types/domain";

function deviceView(device: {
  id: string;
  deviceIdentifier: string;
  status: string;
  elderId: string | null;
  firmwareVersion: string | null;
  lastTelemetryAt: Date | null;
  lastWifiRssi: number | null;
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
      telemetrySource: device.telemetrySource ? { type: device.telemetrySource.type, channelId: device.telemetrySource.channelId } : null,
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

  async assign(auth: AuthContext, deviceId: string, input: { elderId: string; telemetrySource: { type: "THINGSPEAK"; channelId: string } }) {
    if (auth.role !== "CAREGIVER") throw AppError.forbidden("Only caregivers can assign devices.");
    await assertElderAccess(auth, input.elderId, ["CAREGIVER"]);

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
      const d = await tx.device.update({ where: { id: deviceId }, data: { elderId: input.elderId, status: "ACTIVE" } });
      await tx.telemetrySource.upsert({
        where: { deviceId },
        update: { type: input.telemetrySource.type, channelId: input.telemetrySource.channelId },
        create: { deviceId, type: input.telemetrySource.type, channelId: input.telemetrySource.channelId },
      });
      return d;
    });

    await AuditService.record({
      actorUserId: auth.userId,
      action: "device.assign",
      resourceType: "Device",
      resourceId: deviceId,
      metadata: { elderId: input.elderId },
    });

    emitToElderWatchers(input.elderId, "device.updated", deviceView(updated));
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

    if (device.elderId) emitToElderWatchers(device.elderId, "device.updated", deviceView(updated));
    return deviceView(updated);
  },

  async status(auth: AuthContext, deviceId: string) {
    return this.get(auth, deviceId);
  },
};
