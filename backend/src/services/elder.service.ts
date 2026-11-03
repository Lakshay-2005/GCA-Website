import { prisma } from "../db/prisma";
import { TRUSTED_CONTACT_ALERT_WHERE } from "./alertView";
import { AppError } from "../errors/AppError";
import { assertElderAccess, resolveElderRelation } from "./access.service";
import { AuditService } from "./audit.service";
import { NotificationService } from "./notification.service";
import { hashPassword } from "../utils/password";
import { deriveDeviceFreshness } from "./telemetry.service";
import { refreshUserRooms } from "../realtime/socket";
import { hasConsent } from "./access.service";
import { toTrustedContactAlert } from "./alertView";
import { OPEN_STATUSES } from "../domain/alertStateMachine";
import { env } from "../config/env";
import type { AuthContext } from "../types/domain";
import type { AlertSeverity } from "@prisma/client";

const SEVERITY_RANK: Record<AlertSeverity, number> = { INFORMATIONAL: 0, WARNING: 1, CRITICAL: 2, EMERGENCY: 3 };

function highestSeverity(severities: AlertSeverity[]): AlertSeverity | null {
  return severities.reduce<AlertSeverity | null>(
    (highest, s) => (highest === null || SEVERITY_RANK[s] > SEVERITY_RANK[highest] ? s : highest),
    null,
  );
}

function elderSummary(elder: {
  id: string;
  dateOfBirth: Date | null;
  gender: string | null;
  address: string | null;
  interfaceMode: string;
  timezone: string;
  user: { name: string; email: string; phone: string | null };
}) {
  return {
    id: elder.id,
    name: elder.user.name,
    email: elder.user.email,
    phone: elder.user.phone,
    dateOfBirth: elder.dateOfBirth,
    gender: elder.gender,
    address: elder.address,
    interfaceMode: elder.interfaceMode,
    timezone: elder.timezone,
  };
}

export const ElderService = {
  async listAccessible(auth: AuthContext) {
    if (auth.role === "CAREGIVER") {
      const relationships = await prisma.caregiverRelationship.findMany({
        where: { caregiverId: auth.userId, status: "ACTIVE" },
        include: { elder: { include: { user: true } } },
      });
      return relationships.map((r) => elderSummary(r.elder));
    }

    if (auth.role === "TRUSTED_CONTACT") {
      const relationships = await prisma.trustedContactRelationship.findMany({
        where: { contactUserId: auth.userId, status: "ACTIVE" },
        include: { elder: { include: { user: true } } },
      });
      return relationships.map((r) => elderSummary(r.elder));
    }

    if (auth.role === "ELDER") {
      const elder = await prisma.elder.findUnique({ where: { userId: auth.userId }, include: { user: true } });
      return elder ? [elderSummary(elder)] : [];
    }

    return [];
  },

  async getElder(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId);
    const elder = await prisma.elder.findUnique({ where: { id: elderId }, include: { user: true } });
    if (!elder) throw AppError.notFound("Elder not found.");

    const access = await resolveElderRelation(auth, elderId);
    const base = elderSummary(elder);

    // Level 3/4 information (medical history, care notes) requires Caregiver or Self access.
    if (access.relation === "SELF" || access.relation === "CAREGIVER") {
      return { ...base, medicalHistory: elder.medicalHistory, careNotes: access.relation === "CAREGIVER" ? elder.careNotes : undefined };
    }
    return base;
  },

  async updateElder(auth: AuthContext, elderId: string, data: Record<string, unknown>) {
    const access = await assertElderAccess(auth, elderId, ["CAREGIVER"]);
    const elder = await prisma.elder.update({ where: { id: elderId }, data, include: { user: true } });

    await AuditService.record({
      actorUserId: auth.userId,
      action: "elder.update",
      resourceType: "Elder",
      resourceId: elderId,
      metadata: { fields: Object.keys(data), isPrimaryCaregiver: access.isPrimaryCaregiver },
    });

    return elderSummary(elder);
  },

  async createByCaregiver(auth: AuthContext, input: { name: string; email: string; password: string; phone?: string; dateOfBirth?: Date; gender?: string }) {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw AppError.conflict("An account with this email already exists.");

    const passwordHash = await hashPassword(input.password);

    const elder = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name: input.name, email: input.email, passwordHash, role: "ELDER", phone: input.phone },
      });
      const elderProfile = await tx.elder.create({
        data: { userId: user.id, dateOfBirth: input.dateOfBirth, gender: input.gender },
      });
      await tx.caregiverRelationship.create({
        data: { caregiverId: auth.userId, elderId: elderProfile.id, isPrimary: true, status: "ACTIVE" },
      });
      return { ...elderProfile, user };
    });

    await AuditService.record({
      actorUserId: auth.userId,
      action: "elder.create",
      resourceType: "Elder",
      resourceId: elder.id,
    });

    return elderSummary(elder);
  },

  async getCaregiverDashboard(auth: AuthContext) {
    const relationships = await prisma.caregiverRelationship.findMany({
      where: { caregiverId: auth.userId, status: "ACTIVE" },
      include: {
        elder: {
          include: {
            user: true,
            devices: { where: { status: { not: "DISABLED" } } },
            alerts: { where: { status: { in: [...OPEN_STATUSES] } }, orderBy: { detectedAt: "desc" } },
          },
        },
      },
    });

    const elders = relationships.map((r) => {
      const device = r.elder.devices[0];
      return {
        id: r.elder.id,
        name: r.elder.user.name,
        activeAlertCount: r.elder.alerts.length,
        highestActiveSeverity: highestSeverity(r.elder.alerts.map((a) => a.severity)),
        device: device
          ? {
              id: device.id,
              status: device.status,
              freshness: deriveDeviceFreshness(device.lastTelemetryAt),
              lastHeartRate: device.lastHeartRate,
              lastSpo2: device.lastSpo2,
              lastTelemetryAt: device.lastTelemetryAt,
              simulated: device.lastTelemetrySimulated,
            }
          : null,
      };
    });

    const allActiveAlerts = relationships.flatMap((r) => r.elder.alerts);
    const elderIds = elders.map((e) => e.id);

    const [recentAlerts, medicationsNeedingAttention] = elderIds.length
      ? await Promise.all([
          prisma.alert.findMany({
            where: { elderId: { in: elderIds } },
            orderBy: { detectedAt: "desc" },
            take: 8,
            include: { elder: { include: { user: true } } },
          }),
          prisma.medicationDose.count({
            where: { medication: { elderId: { in: elderIds }, isActive: true }, status: { in: ["DUE", "MISSED"] } },
          }),
        ])
      : [[], 0];

    return {
      elders,
      summary: {
        totalElders: elders.length,
        emergencyAlerts: allActiveAlerts.filter((a) => a.severity === "EMERGENCY").length,
        criticalAlerts: allActiveAlerts.filter((a) => a.severity === "CRITICAL").length,
        devicesOffline: elders.filter((e) => e.device?.freshness === "OFFLINE").length,
        medicationsNeedingAttention,
      },
      recentActivity: recentAlerts.map((a) => ({
        id: a.id,
        elderId: a.elderId,
        elderName: a.elder.user.name,
        type: a.type,
        severity: a.severity,
        status: a.status,
        detectedAt: a.detectedAt,
      })),
    };
  },

  async getElderDashboard(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);

    const elder = await prisma.elder.findUnique({
      where: { id: elderId },
      include: {
        user: true,
        devices: { where: { status: { not: "DISABLED" } } },
        alerts: { where: { status: { in: [...OPEN_STATUSES] } }, orderBy: { detectedAt: "desc" } },
        medications: {
          where: { isActive: true },
          include: {
            doses: {
              where: { scheduledFor: { gte: new Date(Date.now() - 12 * 3600_000), lte: new Date(Date.now() + 24 * 3600_000) } },
              orderBy: { scheduledFor: "asc" },
              take: 6,
            },
          },
        },
      },
    });
    if (!elder) throw AppError.notFound("Elder not found.");

    const device = elder.devices[0] ?? null;

    return {
      elder: { id: elder.id, name: elder.user.name, interfaceMode: elder.interfaceMode },
      telemetry: device
        ? {
            heartRate: device.lastHeartRate,
            spo2: device.lastSpo2,
            fallStatus: device.lastFallStatus,
            wifiRssi: device.lastWifiRssi,
            timestamp: device.lastTelemetryAt,
            freshness: deriveDeviceFreshness(device.lastTelemetryAt),
            simulated: device.lastTelemetrySimulated,
            deviceStatus: device.status,
          }
        : null,
      telemetryMode: env.TELEMETRY_MODE,
      timezone: elder.timezone,
      activeAlerts: elder.alerts,
      upcomingMedications: elder.medications.flatMap((m) => m.doses.map((d) => ({ medicationName: m.name, dosage: m.dosage, ...d }))),
    };
  },

  async getTrustedContactDashboard(auth: AuthContext) {
    const relationships = await prisma.trustedContactRelationship.findMany({
      where: { contactUserId: auth.userId, status: "ACTIVE" },
      include: {
        elder: {
          include: {
            user: true,
            alerts: {
              where: TRUSTED_CONTACT_ALERT_WHERE,
              orderBy: { detectedAt: "desc" },
              take: 10,
            },
          },
        },
      },
    });

    return Promise.all(
      relationships.map(async (r) => {
        const vitalsConsent = await hasConsent(r.elder.id, auth.userId, "HEART_RATE");
        return {
          elder: { id: r.elder.id, name: r.elder.user.name },
          isPrimaryEmergencyContact: r.isPrimaryEmergencyContact,
          relationshipLabel: r.relationshipLabel,
          vitalsConsent,
          majorAlerts: r.elder.alerts.map((a) => toTrustedContactAlert(a, { vitalsConsent })),
        };
      }),
    );
  },

  async listTrustedContacts(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);
    const relationships = await prisma.trustedContactRelationship.findMany({
      where: { elderId, status: "ACTIVE" },
      include: { contactUser: true },
    });
    return relationships.map((r) => ({
      id: r.id,
      // Consent is keyed by the contact's user id, not the relationship id.
      userId: r.contactUser.id,
      name: r.contactUser.name,
      email: r.contactUser.email,
      phone: r.contactUser.phone,
      relationshipLabel: r.relationshipLabel,
      isPrimaryEmergencyContact: r.isPrimaryEmergencyContact,
    }));
  },

  async addTrustedContact(auth: AuthContext, elderId: string, input: { email: string; relationshipLabel: string; isPrimaryEmergencyContact?: boolean }) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);

    const contactUser = await prisma.user.findUnique({ where: { email: input.email } });
    if (!contactUser || contactUser.role !== "TRUSTED_CONTACT") {
      throw AppError.validation("The email must belong to a registered Trusted Contact account.");
    }

    const relationship = await prisma.trustedContactRelationship.upsert({
      where: { elderId_contactUserId: { elderId, contactUserId: contactUser.id } },
      update: { status: "ACTIVE", relationshipLabel: input.relationshipLabel, isPrimaryEmergencyContact: input.isPrimaryEmergencyContact ?? false },
      create: {
        elderId,
        contactUserId: contactUser.id,
        relationshipLabel: input.relationshipLabel,
        isPrimaryEmergencyContact: input.isPrimaryEmergencyContact ?? false,
      },
    });

    await AuditService.record({ actorUserId: auth.userId, action: "trustedContact.add", resourceType: "TrustedContactRelationship", resourceId: relationship.id });
    await refreshUserRooms(contactUser.id);

    return relationship;
  },

  async removeTrustedContact(auth: AuthContext, relationshipId: string) {
    const relationship = await prisma.trustedContactRelationship.findUnique({ where: { id: relationshipId } });
    if (!relationship) throw AppError.notFound("Trusted contact relationship not found.");

    await assertElderAccess(auth, relationship.elderId, ["SELF", "CAREGIVER"]);
    await prisma.trustedContactRelationship.update({ where: { id: relationshipId }, data: { status: "INACTIVE" } });

    await AuditService.record({ actorUserId: auth.userId, action: "trustedContact.remove", resourceType: "TrustedContactRelationship", resourceId: relationshipId });
    // Revoke realtime access immediately, not at next reconnect.
    await refreshUserRooms(relationship.contactUserId);
  },

  async getAccessPolicy(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);
    const consents = await prisma.consent.findMany({ where: { elderId }, include: { grantee: true } });
    return consents.map((c) => ({ granteeUserId: c.granteeUserId, granteeName: c.grantee.name, category: c.category, isGranted: c.isGranted }));
  },

  async updateAccessPolicy(auth: AuthContext, elderId: string, granteeUserId: string, updates: { category: string; isGranted: boolean }[]) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);
    // Consent can only be granted to someone who is actually this elder's trusted contact.
    const grantee = await prisma.trustedContactRelationship.findFirst({ where: { elderId, contactUserId: granteeUserId, status: "ACTIVE" } });
    if (!grantee) throw AppError.validation("Consent can only be set for an active trusted contact of this elder.");

    const results = await prisma.$transaction(
      updates.map((u) =>
        prisma.consent.upsert({
          where: { elderId_granteeUserId_category: { elderId, granteeUserId, category: u.category as never } },
          update: { isGranted: u.isGranted, updatedByUserId: auth.userId },
          create: { elderId, granteeUserId, category: u.category as never, isGranted: u.isGranted, updatedByUserId: auth.userId },
        }),
      ),
    );

    await AuditService.record({
      actorUserId: auth.userId,
      action: "consent.update",
      resourceType: "Consent",
      resourceId: elderId,
      metadata: { granteeUserId, updates },
    });
    // Consent changes take effect on live socket subscriptions immediately.
    await refreshUserRooms(granteeUserId);

    return results;
  },

  /**
   * Trusted Contact → Caregiver communication (docs/11 §11, docs/13 §28
   * "[CONTACT CAREGIVER]"). Uses the existing notification service rather
   * than a separate messaging system, matching the voice CONTACT_CAREGIVER
   * pathway used by Elders (docs/15 §22).
   */
  async contactCaregiver(auth: AuthContext, elderId: string, message?: string) {
    const access = await assertElderAccess(auth, elderId, ["TRUSTED_CONTACT"]);
    const elder = await prisma.elder.findUnique({ where: { id: elderId }, include: { user: true } });
    if (!elder) throw AppError.notFound("Elder not found.");

    const contactUser = await prisma.user.findUnique({ where: { id: auth.userId } });
    const caregivers = await prisma.caregiverRelationship.findMany({ where: { elderId, status: "ACTIVE" } });

    for (const rel of caregivers) {
      await NotificationService.create({
        recipientUserId: rel.caregiverId,
        type: "CAREGIVER_MESSAGE",
        title: `${contactUser?.name ?? "A trusted contact"} would like to speak with you`,
        body: message?.trim() || `Regarding ${elder.user.name}. Please reach out when you can.`,
      });
    }

    await AuditService.record({
      actorUserId: auth.userId,
      action: "trustedContact.contactCaregiver",
      resourceType: "Elder",
      resourceId: elderId,
      metadata: { isPrimaryEmergencyContact: access.isPrimaryEmergencyContact },
    });

    return { notified: caregivers.length };
  },
};
