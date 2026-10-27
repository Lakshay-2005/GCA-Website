import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess } from "./access.service";
import { AuditService } from "./audit.service";
import { NotificationService } from "./notification.service";
import { emitToElderWatchers } from "../realtime/socket";
import type { AuthContext } from "../types/domain";
import type { AlertSeverity, AlertType, EmergencyTriggerSource, Prisma } from "@prisma/client";

const DEDUPE_COOLDOWN_MS = 5 * 60 * 1000;

interface CreateAlertInput {
  elderId: string;
  deviceId?: string | null;
  type: AlertType;
  severity: AlertSeverity;
  sensorSnapshot?: Prisma.InputJsonValue;
  riskInfo?: Prisma.InputJsonValue;
  dedupeKey?: string;
  triggerSource?: EmergencyTriggerSource;
}

function isEmergency(severity: AlertSeverity) {
  return severity === "EMERGENCY";
}

async function addTimelineEvent(alertId: string, eventType: string, message: string, actorUserId?: string) {
  await prisma.alertTimelineEvent.create({ data: { alertId, eventType, message, actorUserId } });
}

async function getActiveCaregivers(elderId: string) {
  const relationships = await prisma.caregiverRelationship.findMany({
    where: { elderId, status: "ACTIVE" },
    include: { caregiver: true },
    orderBy: { isPrimary: "desc" },
  });
  return relationships.map((r) => r.caregiver);
}

async function getActiveTrustedContacts(elderId: string) {
  const relationships = await prisma.trustedContactRelationship.findMany({
    where: { elderId, status: "ACTIVE" },
    include: { contactUser: true },
    orderBy: { isPrimaryEmergencyContact: "desc" },
  });
  return relationships.map((r) => r.contactUser);
}

function alertTitle(type: AlertType, elderName: string): string {
  switch (type) {
    case "FALL":
      return `Fall Detected — ${elderName}`;
    case "SOS":
      return `SOS Triggered — ${elderName}`;
    case "DEVICE_OFFLINE":
      return `Device Offline — ${elderName}`;
    case "TELEMETRY_STALE":
      return `Telemetry Delayed — ${elderName}`;
    case "HEALTH_ANOMALY":
      return `Health Anomaly — ${elderName}`;
    case "MEDICATION_MISSED":
      return `Missed Medication — ${elderName}`;
    default:
      return `System Alert — ${elderName}`;
  }
}

const NOTIFICATION_TYPE_BY_ALERT_TYPE = {
  FALL: "FALL_DETECTED",
  SOS: "SOS_TRIGGERED",
  DEVICE_OFFLINE: "DEVICE_OFFLINE",
  TELEMETRY_STALE: "TELEMETRY_STALE",
  HEALTH_ANOMALY: "HEALTH_ANOMALY",
  MEDICATION_MISSED: "MEDICATION_MISSED",
  SYSTEM: "SYSTEM",
} as const;

export const AlertService = {
  /**
   * Central alert creation entry point (docs/14 §5-9). Used by the telemetry
   * polling job (device/health events), the SOS endpoint, and the voice
   * REPORT_FALL/TRIGGER_SOS intents. Applies deduplication so repeated raw
   * signals for the same logical event do not create alert spam (docs/14 §24-26).
   */
  async createAlert(input: CreateAlertInput) {
    if (input.dedupeKey) {
      const recentDuplicate = await prisma.alert.findFirst({
        where: {
          elderId: input.elderId,
          dedupeKey: input.dedupeKey,
          status: { notIn: ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"] },
          detectedAt: { gte: new Date(Date.now() - DEDUPE_COOLDOWN_MS) },
        },
      });
      if (recentDuplicate) return recentDuplicate;
    }

    const elder = await prisma.elder.findUnique({ where: { id: input.elderId }, include: { user: true } });
    if (!elder) throw AppError.notFound("Elder not found.");

    const alert = await prisma.alert.create({
      data: {
        elderId: input.elderId,
        deviceId: input.deviceId ?? undefined,
        type: input.type,
        severity: input.severity,
        status: "DETECTED",
        sensorSnapshot: input.sensorSnapshot,
        riskInfo: input.riskInfo,
        dedupeKey: input.dedupeKey,
      },
    });
    await addTimelineEvent(alert.id, "DETECTED", "Event detected.");

    emitToElderWatchers(input.elderId, "alert.created", alert);

    if (isEmergency(input.severity)) {
      await prisma.emergency.create({
        data: { alertId: alert.id, triggerSource: input.triggerSource ?? "ALGORITHM" },
      });
    }

    // MVP: no separate async algorithm confirmation stage yet — confirm immediately.
    await prisma.alert.update({ where: { id: alert.id }, data: { status: "CONFIRMED" } });
    await addTimelineEvent(alert.id, "CONFIRMED", "Event confirmed.");

    await this.notifyCaregivers(alert.id, elder.id, elder.user.name, input.type, input.severity);

    if (isEmergency(input.severity)) {
      await NotificationService.create({
        recipientUserId: elder.userId,
        alertId: alert.id,
        type: "EMERGENCY_CONFIRMATION",
        severity: input.severity,
        title: "We've alerted your caregiver",
        body: "Help is on the way. Your caregiver has been notified.",
      });
    }

    const updated = await prisma.alert.update({ where: { id: alert.id }, data: { status: "NOTIFIED" } });
    emitToElderWatchers(input.elderId, "alert.updated", updated);
    return updated;
  },

  async notifyCaregivers(alertId: string, elderId: string, elderName: string, type: AlertType, severity: AlertSeverity) {
    const caregivers = await getActiveCaregivers(elderId);
    const title = alertTitle(type, elderName);
    const body = `${elderName} — ${severity === "EMERGENCY" ? "Immediate response required." : "Please review this alert."}`;

    for (const caregiver of caregivers) {
      await NotificationService.create({
        recipientUserId: caregiver.id,
        alertId,
        type: NOTIFICATION_TYPE_BY_ALERT_TYPE[type],
        severity,
        title,
        body,
      });
    }
    await addTimelineEvent(alertId, "CAREGIVER_NOTIFIED", `Notified ${caregivers.length} caregiver(s).`);
  },

  async escalateToTrustedContacts(alertId: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId }, include: { elder: { include: { user: true } }, emergency: true } });
    if (!alert || alert.status === "RESOLVED" || alert.status === "CANCELLED" || alert.status === "FALSE_POSITIVE") return;
    if (alert.currentEscalationTier !== "TIER_2_CAREGIVER") return;

    await addTimelineEvent(alertId, "CAREGIVER_UNRESPONSIVE", "Caregiver did not acknowledge in time. Escalating.");

    const contacts = await getActiveTrustedContacts(alert.elderId);
    const title = `Emergency — ${alert.elder.user.name}`;
    const body = `A major emergency involving ${alert.elder.user.name} has not been acknowledged by the caregiver.`;

    for (const contact of contacts) {
      await NotificationService.create({
        recipientUserId: contact.id,
        alertId,
        type: "EMERGENCY_ESCALATION",
        severity: "EMERGENCY",
        title,
        body,
      });
    }

    const updated = await prisma.alert.update({
      where: { id: alertId },
      data: { status: "ESCALATED", currentEscalationTier: "TIER_3_TRUSTED_CONTACT" },
    });
    if (alert.emergency) {
      await prisma.emergency.update({ where: { id: alert.emergency.id }, data: { escalatedToTrustedContactAt: new Date() } });
    }
    await addTimelineEvent(alertId, "ESCALATED", `Escalated to ${contacts.length} trusted contact(s).`);
    emitToElderWatchers(alert.elderId, "alert.escalated", updated);
    return updated;
  },

  async escalateToEmergencyServices(alertId: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId }, include: { emergency: true } });
    if (!alert || alert.currentEscalationTier !== "TIER_3_TRUSTED_CONTACT") return;
    if (["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(alert.status)) return;

    // Emergency-service dispatch integration is out of current MVP scope (docs/14 §11).
    // We record the tier transition so the workflow and UI remain accurate.
    await prisma.alert.update({ where: { id: alertId }, data: { currentEscalationTier: "TIER_4_EMERGENCY_SERVICES" } });
    await addTimelineEvent(alertId, "TIER_4_DUE", "Trusted contact has not responded. Emergency-service escalation is due (integration pending).");
  },

  async acknowledge(auth: AuthContext, alertId: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert) throw AppError.notFound("Alert not found.");
    await assertElderAccess(auth, alert.elderId, ["CAREGIVER"]);

    if (["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(alert.status)) {
      throw AppError.conflict("This alert has already been closed.");
    }

    const updated = await prisma.alert.update({
      where: { id: alertId },
      data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date(), acknowledgedByUserId: auth.userId },
    });

    await addTimelineEvent(alertId, "ACKNOWLEDGED", "Caregiver acknowledged the alert.", auth.userId);
    await AuditService.record({ actorUserId: auth.userId, action: "alert.acknowledge", resourceType: "Alert", resourceId: alertId });
    emitToElderWatchers(alert.elderId, "alert.acknowledged", updated);
    return updated;
  },

  async resolve(auth: AuthContext, alertId: string, resolutionNote?: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert) throw AppError.notFound("Alert not found.");
    await assertElderAccess(auth, alert.elderId, ["CAREGIVER"]);

    const updated = await prisma.alert.update({
      where: { id: alertId },
      data: { status: "RESOLVED", resolvedAt: new Date(), resolvedByUserId: auth.userId, resolutionNote },
    });

    await addTimelineEvent(alertId, "RESOLVED", resolutionNote ? `Alert resolved: ${resolutionNote}` : "Alert resolved.", auth.userId);
    await AuditService.record({ actorUserId: auth.userId, action: "alert.resolve", resourceType: "Alert", resourceId: alertId });
    emitToElderWatchers(alert.elderId, "alert.resolved", updated);
    return updated;
  },

  async markFalsePositive(auth: AuthContext, alertId: string, reason?: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert) throw AppError.notFound("Alert not found.");
    await assertElderAccess(auth, alert.elderId, ["CAREGIVER"]);

    const updated = await prisma.alert.update({
      where: { id: alertId },
      data: { status: "FALSE_POSITIVE", falsePositiveReason: reason, resolvedAt: new Date(), resolvedByUserId: auth.userId },
    });

    await addTimelineEvent(alertId, "FALSE_POSITIVE", reason ? `Marked false positive: ${reason}` : "Marked false positive.", auth.userId);
    await AuditService.record({ actorUserId: auth.userId, action: "alert.falsePositive", resourceType: "Alert", resourceId: alertId });
    emitToElderWatchers(alert.elderId, "alert.updated", updated);
    return updated;
  },

  async list(auth: AuthContext, filters: { elderId?: string; status?: string; severity?: string; type?: string; page: number; limit: number }) {
    let elderIds: string[] | undefined;

    if (auth.role === "CAREGIVER") {
      const rels = await prisma.caregiverRelationship.findMany({ where: { caregiverId: auth.userId, status: "ACTIVE" }, select: { elderId: true } });
      elderIds = rels.map((r) => r.elderId);
    } else if (auth.role === "TRUSTED_CONTACT") {
      const rels = await prisma.trustedContactRelationship.findMany({ where: { contactUserId: auth.userId, status: "ACTIVE" }, select: { elderId: true } });
      elderIds = rels.map((r) => r.elderId);
    } else if (auth.role === "ELDER") {
      const elder = await prisma.elder.findUnique({ where: { userId: auth.userId }, select: { id: true } });
      elderIds = elder ? [elder.id] : [];
    } else {
      // Platform Administrator does not access elder-specific alert content (docs/17 §9).
      throw AppError.forbidden("Administrators do not have access to elder alerts.");
    }

    if (filters.elderId && !elderIds.includes(filters.elderId)) {
      throw AppError.forbidden("You are not authorized to view alerts for this elder.");
    }

    const where = {
      elderId: filters.elderId ? filters.elderId : { in: elderIds },
      ...(filters.status ? { status: filters.status as never } : {}),
      ...(filters.severity ? { severity: filters.severity as never } : {}),
      ...(filters.type ? { type: filters.type as never } : {}),
      ...(auth.role === "TRUSTED_CONTACT" ? { severity: { in: ["EMERGENCY", "CRITICAL"] } as never } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.alert.findMany({
        where,
        orderBy: { detectedAt: "desc" },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        include: { elder: { include: { user: { select: { name: true } } } } },
      }),
      prisma.alert.count({ where }),
    ]);

    return { items, total };
  },

  async get(auth: AuthContext, alertId: string) {
    const alert = await prisma.alert.findUnique({
      where: { id: alertId },
      include: { elder: { include: { user: { select: { name: true } } } }, emergency: true },
    });
    if (!alert) throw AppError.notFound("Alert not found.");
    await assertElderAccess(auth, alert.elderId);
    return alert;
  },

  async getTimeline(auth: AuthContext, alertId: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert) throw AppError.notFound("Alert not found.");
    await assertElderAccess(auth, alert.elderId);
    return prisma.alertTimelineEvent.findMany({ where: { alertId }, orderBy: { createdAt: "asc" } });
  },

  async triggerSOS(auth: AuthContext, elderId: string, source: EmergencyTriggerSource = "WEB_SOS") {
    await assertElderAccess(auth, elderId, ["SELF"]);

    const device = await prisma.device.findFirst({ where: { elderId, status: { not: "DISABLED" } } });

    return this.createAlert({
      elderId,
      deviceId: device?.id ?? null,
      type: "SOS",
      severity: "EMERGENCY",
      triggerSource: source,
      dedupeKey: `SOS:${elderId}`,
    });
  },

  async getActiveEmergency(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    const alert = await prisma.alert.findFirst({
      where: { elderId, severity: "EMERGENCY", status: { notIn: ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"] } },
      orderBy: { detectedAt: "desc" },
      include: { emergency: true },
    });
    return alert;
  },

  async manualEscalate(auth: AuthContext, emergencyId: string) {
    const emergency = await prisma.emergency.findUnique({ where: { id: emergencyId }, include: { alert: true } });
    if (!emergency) throw AppError.notFound("Emergency not found.");
    await assertElderAccess(auth, emergency.alert.elderId, ["CAREGIVER"]);

    if (emergency.alert.currentEscalationTier === "TIER_2_CAREGIVER") {
      return this.escalateToTrustedContacts(emergency.alertId);
    }
    if (emergency.alert.currentEscalationTier === "TIER_3_TRUSTED_CONTACT") {
      return this.escalateToEmergencyServices(emergency.alertId);
    }
    throw AppError.conflict("This emergency cannot be escalated further from its current tier.");
  },
};
