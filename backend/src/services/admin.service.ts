import { randomUUID } from "crypto";
import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { AuditService } from "./audit.service";
import { deriveDeviceFreshness } from "./telemetry.service";
import { hashPassword } from "../utils/password";
import { env } from "../config/env";
import { DeliveryService } from "./delivery.service";
import { getSmsProvider } from "../integrations/sms";
import { getJobHeartbeats } from "../jobs/runner";
import { refreshUserRooms } from "../realtime/socket";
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
  /**
   * Operational health derived from real checks and observed results — never
   * hard-coded "OK". Contains no clinical data, secrets, or destinations.
   * Job heartbeats are for the instance serving this request.
   */
  async systemHealth() {
    let database: "OK" | "DOWN" = "OK";
    let databaseLatencyMs: number | null = null;
    try {
      const t = Date.now();
      await prisma.$queryRaw`SELECT 1`;
      databaseLatencyMs = Date.now() - t;
    } catch {
      database = "DOWN";
    }

    const [totalUsers, totalDevices, devicesByStatus, activeSystemAlertCount, sources, deliveries24h] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.device.count(),
      prisma.device.groupBy({ by: ["status"], _count: true }),
      prisma.alert.count({ where: { type: "SYSTEM", status: { notIn: ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"] } } }),
      prisma.telemetrySource.findMany({ select: { lastPollStatus: true, lastPolledAt: true, consecutiveFailures: true } }),
      DeliveryService.summary(),
    ]);

    const sms = getSmsProvider().configStatus();
    const pollStatusCounts = sources.reduce<Record<string, number>>((acc, src) => {
      const k = src.lastPollStatus ?? "NEVER_POLLED";
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {});
    const failingSources = sources.filter((src) => src.consecutiveFailures >= 3).length;
    const deliveryFailures = (deliveries24h.FAILED ?? 0) + (deliveries24h.NOT_CONFIGURED ?? 0) + (deliveries24h.UNKNOWN ?? 0);

    return {
      generatedAt: new Date().toISOString(),
      backend: { status: "OK" as const, uptimeSeconds: Math.round(process.uptime()), nodeEnv: env.NODE_ENV },
      database: { status: database, latencyMs: databaseLatencyMs },
      telemetry: {
        mode: env.TELEMETRY_MODE,
        status: env.TELEMETRY_MODE === "mock" ? "SIMULATED" : failingSources > 0 ? "DEGRADED" : sources.length ? "OK" : "NOT_CONFIGURED",
        sources: sources.length,
        failingSources,
        pollStatusCounts,
        readKeyConfigured: Boolean(env.THINGSPEAK_READ_API_KEY),
      },
      notifications: {
        inApp: "OK" as const,
        email: { provider: env.NOTIFICATION_EMAIL_PROVIDER, state: "simulated" as const },
        sms: { ...sms, status: sms.state === "configured" ? (deliveryFailures > 0 ? "DEGRADED" : "OK") : sms.state.toUpperCase() },
        deliveriesLast24h: deliveries24h,
      },
      jobs: getJobHeartbeats(),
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
    if (status === "DISABLED") {
      await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await AuditService.record({ actorUserId: auth.userId, action: "admin.user.setStatus", resourceType: "User", resourceId: userId, metadata: { status } });
    await refreshUserRooms(userId);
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
      metadata: { role: target.role },
    });
    await refreshUserRooms(userId);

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
        escalationCheckIntervalMs: env.ESCALATION_CHECK_INTERVAL_MS,
        emergencyServicesIntegration: "NOT_IMPLEMENTED",
      },
      telemetry: {
        mode: env.TELEMETRY_MODE,
        thingSpeakPollIntervalMs: env.THINGSPEAK_POLL_INTERVAL_MS,
        thingSpeakFetchResults: env.THINGSPEAK_FETCH_RESULTS,
        deviceStaleThresholdMs: env.DEVICE_STALE_THRESHOLD_MS,
        deviceOfflineThresholdMs: env.DEVICE_OFFLINE_THRESHOLD_MS,
      },
      voice: { provider: env.VOICE_PROVIDER, supportedLanguages: ["EN", "HI"] },
      notifications: {
        emailProvider: env.NOTIFICATION_EMAIL_PROVIDER,
        smsProvider: env.NOTIFICATION_SMS_PROVIDER,
        smsConfig: getSmsProvider().configStatus(),
        maxAttempts: env.NOTIFICATION_MAX_ATTEMPTS,
        retryBaseMs: env.NOTIFICATION_RETRY_BASE_MS,
        deliveryReportsEnabled: Boolean(env.PUBLIC_BACKEND_URL && env.SMS_WEBHOOK_SECRET),
      },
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
      lastTelemetrySimulated: d.lastTelemetrySimulated,
      firmwareVersion: d.firmwareVersion,
      lastPollStatus: d.telemetrySource?.lastPollStatus ?? null,
      lastPolledAt: d.telemetrySource?.lastPolledAt ?? null,
      lastPollError: d.telemetrySource?.lastPollError ?? null,
      consecutivePollFailures: d.telemetrySource?.consecutiveFailures ?? 0,
    }));
  },
};
