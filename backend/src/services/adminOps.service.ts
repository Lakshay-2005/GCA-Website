import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { AuditService } from "./audit.service";
import { DeviceService } from "./device.service";
import { refreshUserRooms } from "../realtime/socket";
import type { AuthContext } from "../types/domain";

/**
 * Administrator operations on accounts, relationships and device infrastructure.
 * Returns names, emails and identifiers only — never vitals, alerts, medical
 * history, medication or report content. Admins can link caregivers and
 * (de)activate relationships, but cannot grant themselves elder access:
 * an ADMIN account can never be a caregiver or trusted contact.
 */
export const AdminOpsService = {
  async listElders() {
    const elders = await prisma.elder.findMany({
      where: { user: { deletedAt: null } },
      select: { id: true, user: { select: { name: true, email: true, status: true } }, devices: { select: { id: true, deviceIdentifier: true } } },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    return elders.map((e) => ({ elderId: e.id, name: e.user.name, email: e.user.email, status: e.user.status, devices: e.devices }));
  },

  async listRelationships() {
    const [caregivers, contacts] = await Promise.all([
      prisma.caregiverRelationship.findMany({
        include: { caregiver: { select: { id: true, name: true, email: true } }, elder: { select: { id: true, user: { select: { name: true } } } } },
        orderBy: { createdAt: "asc" },
        take: 1000,
      }),
      prisma.trustedContactRelationship.findMany({
        include: { contactUser: { select: { id: true, name: true, email: true } }, elder: { select: { id: true, user: { select: { name: true } } } } },
        orderBy: { createdAt: "asc" },
        take: 1000,
      }),
    ]);
    return [
      ...caregivers.map((r) => ({
        id: r.id,
        kind: "CAREGIVER" as const,
        status: r.status,
        elderId: r.elder.id,
        elderName: r.elder.user.name,
        person: r.caregiver,
        detail: r.isPrimary ? "Primary caregiver" : "Caregiver",
      })),
      ...contacts.map((r) => ({
        id: r.id,
        kind: "TRUSTED_CONTACT" as const,
        status: r.status,
        elderId: r.elder.id,
        elderName: r.elder.user.name,
        person: r.contactUser,
        detail: `${r.relationshipLabel}${r.isPrimaryEmergencyContact ? " · primary emergency contact" : ""}`,
      })),
    ];
  },

  async linkCaregiver(auth: AuthContext, input: { caregiverUserId: string; elderId: string; isPrimary?: boolean }) {
    const caregiver = await prisma.user.findUnique({ where: { id: input.caregiverUserId } });
    if (!caregiver || caregiver.deletedAt || caregiver.role !== "CAREGIVER") throw AppError.validation("Choose an active caregiver account.");
    const elder = await prisma.elder.findUnique({ where: { id: input.elderId } });
    if (!elder) throw AppError.notFound("Elder not found.");
    const rel = await prisma.caregiverRelationship.upsert({
      where: { caregiverId_elderId: { caregiverId: caregiver.id, elderId: elder.id } },
      update: { status: "ACTIVE", isPrimary: input.isPrimary ?? false },
      create: { caregiverId: caregiver.id, elderId: elder.id, status: "ACTIVE", isPrimary: input.isPrimary ?? false },
    });
    await AuditService.record({ actorUserId: auth.userId, action: "admin.relationship.linkCaregiver", resourceType: "CaregiverRelationship", resourceId: rel.id });
    await refreshUserRooms(caregiver.id);
    return rel;
  },

  async setRelationshipStatus(auth: AuthContext, kind: "CAREGIVER" | "TRUSTED_CONTACT", id: string, status: "ACTIVE" | "INACTIVE") {
    if (kind === "CAREGIVER") {
      const rel = await prisma.caregiverRelationship.findUnique({ where: { id } });
      if (!rel) throw AppError.notFound("Relationship not found.");
      await prisma.caregiverRelationship.update({ where: { id }, data: { status } });
      await refreshUserRooms(rel.caregiverId);
    } else {
      const rel = await prisma.trustedContactRelationship.findUnique({ where: { id } });
      if (!rel) throw AppError.notFound("Relationship not found.");
      if (status === "ACTIVE") throw AppError.forbidden("Trusted contacts are added by the elder or their caregiver, who also control consent.");
      await prisma.trustedContactRelationship.update({ where: { id }, data: { status } });
      await refreshUserRooms(rel.contactUserId);
    }
    await AuditService.record({ actorUserId: auth.userId, action: "admin.relationship.setStatus", resourceType: kind, resourceId: id, metadata: { status } });
    return { id, kind, status };
  },

  async registerDevice(auth: AuthContext, input: { deviceIdentifier: string; firmwareVersion?: string }) {
    const existing = await prisma.device.findUnique({ where: { deviceIdentifier: input.deviceIdentifier } });
    if (existing) throw AppError.conflict("A device with this identifier is already registered.");
    const device = await prisma.device.create({
      data: { deviceIdentifier: input.deviceIdentifier, firmwareVersion: input.firmwareVersion, registeredByUserId: auth.userId, status: "REGISTERED" },
    });
    await AuditService.record({ actorUserId: auth.userId, action: "admin.device.register", resourceType: "Device", resourceId: device.id });
    return { id: device.id, deviceIdentifier: device.deviceIdentifier };
  },

  async assignDevice(auth: AuthContext, deviceId: string, input: { elderId: string; channelId: string; readApiKey?: string }) {
    const elder = await prisma.elder.findUnique({ where: { id: input.elderId } });
    if (!elder) throw AppError.notFound("Elder not found.");
    const result = await DeviceService.assignCore(auth.userId, deviceId, {
      elderId: input.elderId,
      telemetrySource: { type: "THINGSPEAK", channelId: input.channelId, readApiKey: input.readApiKey },
    });
    return { id: result.id, deviceIdentifier: result.deviceIdentifier, elderId: result.elderId, status: result.status };
  },

  async unassignDevice(auth: AuthContext, deviceId: string) {
    const device = await prisma.device.findUnique({ where: { id: deviceId } });
    if (!device) throw AppError.notFound("Device not found.");
    await prisma.device.update({ where: { id: deviceId }, data: { elderId: null, status: device.status === "DISABLED" ? "DISABLED" : "REGISTERED" } });
    await AuditService.record({ actorUserId: auth.userId, action: "admin.device.unassign", resourceType: "Device", resourceId: deviceId, metadata: { previousElderId: device.elderId } });
    return { id: deviceId, elderId: null };
  },
};
