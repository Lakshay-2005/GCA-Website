import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { AuditService } from "./audit.service";
import { deriveDeviceFreshness } from "./telemetry.service";
import { env } from "../config/env";
import type { AuthContext } from "../types/domain";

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

  async listUsers(params: { page: number; limit: number; role?: string }) {
    const where = params.role ? { role: params.role as never } : {};
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { id: true, name: true, email: true, role: true, status: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.user.count({ where }),
    ]);
    return { items, total };
  },

  async setUserStatus(auth: AuthContext, userId: string, status: "ACTIVE" | "DISABLED") {
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw AppError.notFound("User not found.");
    if (target.role === "ADMIN" && status === "DISABLED") {
      throw AppError.forbidden("Administrator accounts cannot be disabled through this endpoint.");
    }

    const updated = await prisma.user.update({ where: { id: userId }, data: { status } });
    await AuditService.record({ actorUserId: auth.userId, action: "admin.user.setStatus", resourceType: "User", resourceId: userId, metadata: { status } });
    return { id: updated.id, name: updated.name, email: updated.email, role: updated.role, status: updated.status };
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
