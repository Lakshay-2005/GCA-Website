import { randomUUID } from "crypto";
import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { AuditService } from "./audit.service";
import { deriveDeviceFreshness } from "./telemetry.service";
import { hashPassword } from "../utils/password";
import { env } from "../config/env";
import type { AuthContext } from "../types/domain";

function toAdminUserView(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  phone: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    status: user.deletedAt ? "DELETED" : user.status,
    createdAt: user.createdAt,
  };
}

/**
 * Platform Administrator services (docs/13 §30-34, docs/17 §9).
 * Strictly technical/platform scope — never returns elder health data,
 * medical history, telemetry values, or alert clinical content.
 */
export const AdminService = {
  async systemHealth() {
    let databaseHealthy = true;
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      databaseHealthy = false;
    }

    const [totalUsers, totalDevices, devicesByStatus, activeSystemAlertCount] = await Promise.all([
      prisma.user.count(),
      prisma.device.count(),
      prisma.device.groupBy({ by: ["status"], _count: true }),
      prisma.alert.count({ where: { type: "SYSTEM", status: { notIn: ["RESOLVED", "CANCELLED"] } } }),
    ]);

    return {
      backend: "OK",
      database: databaseHealthy ? "OK" : "DOWN",
      notificationService: "OK",
      totalUsers,
      totalDevices,
      devicesByStatus,
      activeSystemAlertCount,
    };
  },

  async listUsers(params: { page: number; limit: number; role?: string; includeDeleted?: boolean }) {
    const where = {
      ...(params.role ? { role: params.role as never } : {}),
      ...(params.includeDeleted ? {} : { deletedAt: null }),
    };
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { id: true, name: true, email: true, role: true, status: true, phone: true, deletedAt: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.user.count({ where }),
    ]);
    return { items: items.map(toAdminUserView), total };
  },

  /**
   * Admin-initiated account creation (docs/13 §31). Elder accounts are
   * deliberately excluded — elder profiles are created through the
   * Caregiver "add elder" workflow (`ElderService.createByCaregiver`),
   * which establishes the required caregiver relationship at creation time.
   */
  async createUser(auth: AuthContext, input: { name: string; email: string; password: string; role: "CAREGIVER" | "TRUSTED_CONTACT" | "ADMIN"; phone?: string }) {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw AppError.conflict("An account with this email already exists.");

    const passwordHash = await hashPassword(input.password);
    const created = await prisma.user.create({
      data: { name: input.name, email: input.email, passwordHash, role: input.role, phone: input.phone },
    });

    await AuditService.record({ actorUserId: auth.userId, action: "admin.user.create", resourceType: "User", resourceId: created.id, metadata: { role: input.role } });
    return toAdminUserView(created);
  },

  async updateUser(auth: AuthContext, userId: string, input: { name?: string; phone?: string; email?: string }) {
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target || target.deletedAt) throw AppError.notFound("User not found.");

    if (input.email && input.email !== target.email) {
      const existing = await prisma.user.findUnique({ where: { email: input.email } });
      if (existing) throw AppError.conflict("An account with this email already exists.");
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { name: input.name, phone: input.phone, email: input.email },
    });

    await AuditService.record({ actorUserId: auth.userId, action: "admin.user.update", resourceType: "User", resourceId: userId, metadata: { fields: Object.keys(input) } });
    return toAdminUserView(updated);
  },

  async setUserStatus(auth: AuthContext, userId: string, status: "ACTIVE" | "DISABLED") {
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target || target.deletedAt) throw AppError.notFound("User not found.");
    if (target.role === "ADMIN" && status === "DISABLED") {
      throw AppError.forbidden("Administrator accounts cannot be disabled through this endpoint.");
    }

    const updated = await prisma.user.update({ where: { id: userId }, data: { status } });
    await AuditService.record({ actorUserId: auth.userId, action: "admin.user.setStatus", resourceType: "User", resourceId: userId, metadata: { status } });
    return toAdminUserView(updated);
  },

  /**
   * Account deletion (docs/17 §37): distinct from deactivation. Anonymizes
   * personally-identifying fields and revokes access/sessions, but never
   * hard-deletes the row — related Elder/health/alert/audit records must
   * remain intact for the audit trail and for elders whose caregiver or
   * trusted-contact account is removed. Relationship rows are deactivated
   * (not deleted) to avoid dangling "active" access for a removed account.
   */
  async deleteUser(auth: AuthContext, userId: string) {
    if (userId === auth.userId) {
      throw AppError.forbidden("You cannot delete your own account.");
    }

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target || target.deletedAt) throw AppError.notFound("User not found.");
    if (target.role === "ADMIN") {
      throw AppError.forbidden("Administrator accounts cannot be deleted through this endpoint.");
    }

    const anonymizedEmail = `deleted-${userId}@deleted.gca.invalid`;
    const unusablePasswordHash = await hashPassword(randomUUID());

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          name: "Deleted User",
          email: anonymizedEmail,
          phone: null,
          passwordHash: unusablePasswordHash,
          status: "DISABLED",
          deletedAt: new Date(),
        },
      });
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });

      if (target.role === "CAREGIVER") {
        await tx.caregiverRelationship.updateMany({ where: { caregiverId: userId }, data: { status: "INACTIVE" } });
      }
      if (target.role === "TRUSTED_CONTACT") {
        await tx.trustedContactRelationship.updateMany({ where: { contactUserId: userId }, data: { status: "INACTIVE" } });
        await tx.consent.updateMany({ where: { granteeUserId: userId }, data: { isGranted: false } });
      }
    });

    await AuditService.record({
      actorUserId: auth.userId,
      action: "admin.user.delete",
      resourceType: "User",
      resourceId: userId,
      metadata: { role: target.role, deletedEmail: target.email },
    });

    return { id: userId, deleted: true };
  },

  /**
   * Read-only view of effective system configuration (docs/13 §34).
   * These values are environment-driven, not DB-backed, so they are
   * displayed rather than made directly editable here — changing them
   * requires updating backend/.env and restarting the service. Only
   * non-secret operational values are exposed; credentials never are.
   */
  async getConfiguration() {
    return {
      alerts: {
        caregiverAckTimeoutMs: env.CAREGIVER_ACK_TIMEOUT_MS,
        trustedContactEscalationTimeoutMs: env.TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS,
      },
      telemetry: {
        thingSpeakPollIntervalMs: env.THINGSPEAK_POLL_INTERVAL_MS,
        deviceStaleThresholdMs: env.DEVICE_STALE_THRESHOLD_MS,
        deviceOfflineThresholdMs: env.DEVICE_OFFLINE_THRESHOLD_MS,
      },
      voice: { provider: env.VOICE_PROVIDER, supportedLanguages: ["EN", "HI"] },
      notifications: { emailProvider: env.NOTIFICATION_EMAIL_PROVIDER, smsProvider: env.NOTIFICATION_SMS_PROVIDER },
    };
  },

  async deviceInfrastructure() {
    const devices = await prisma.device.findMany({ orderBy: { createdAt: "desc" }, include: { telemetrySource: true } });
    return devices.map((d) => ({
      id: d.id,
      deviceIdentifier: d.deviceIdentifier,
      status: d.status,
      freshness: deriveDeviceFreshness(d.lastTelemetryAt),
      elderId: d.elderId,
      telemetrySourceType: d.telemetrySource?.type ?? null,
      lastTelemetryAt: d.lastTelemetryAt,
    }));
  },
};
