import { Prisma, type Alert, type AlertSeverity, type AlertStatus, type AlertType, type EmergencyTriggerSource } from "@prisma/client";
import { prisma } from "../db/prisma";
import { env } from "../config/env";
import { escalationTimeoutsMs } from "./emergencySettings.service";
import { AppError } from "../errors/AppError";
import { logger } from "../utils/logger";
import { assertElderAccess, hasConsent, type ElderAccess } from "./access.service";
import { AuditService } from "./audit.service";
import { NotificationService } from "./notification.service";
import { DeliveryService } from "./delivery.service";
import { addTimelineEvent } from "./alertTimeline";
import { isVisibleToTrustedContact, toTrustedContactAlert, TRUSTED_CONTACT_ALERT_WHERE } from "./alertView";
import { emitAlertEvent } from "../realtime/socket";
import {
  ALLOWED_FROM,
  ELDER_CANCELLABLE_TYPES,
  OPEN_STATUSES,
  TRUSTED_CONTACT_VISIBLE_SEVERITIES,
  ackDeadlineFrom,
  escalatesAutomatically,
  isTerminal,
} from "../domain/alertStateMachine";
import type { AuthContext } from "../types/domain";

export interface CreateAlertInput {
  elderId: string;
  deviceId?: string | null;
  type: AlertType;
  severity: AlertSeverity;
  sensorSnapshot?: Prisma.InputJsonValue;
  riskInfo?: Prisma.InputJsonValue;
  /**
   * Logical-incident key for sources without their own event identity (SOS
   * button, device-offline, missed dose). While an alert with the same key is
   * open, repeat triggers attach to it instead of creating a duplicate.
   */
  dedupeKey?: string;
  /**
   * Stable per-incident identity from the device (e.g. "fall-seq:12"). Unique
   * per device, so replays of the same event are idempotent while a genuinely
   * new fall always creates a new alert — no time-window suppression.
   */
  sourceEventId?: string;
  detectedAt?: Date;
  triggerSource?: EmergencyTriggerSource;
  timelineNote?: string;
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

const ALERT_LABEL: Record<AlertType, string> = {
  FALL: "Possible fall detected",
  SOS: "SOS triggered",
  DEVICE_OFFLINE: "Device offline",
  TELEMETRY_STALE: "Telemetry delayed",
  HEALTH_ANOMALY: "Health alert",
  MEDICATION_MISSED: "Missed medication",
  SYSTEM: "System alert",
};

function alertTitle(type: AlertType, elderName: string): string {
  return `${ALERT_LABEL[type]} — ${elderName}`;
}

async function activeCaregivers(elderId: string) {
  const rels = await prisma.caregiverRelationship.findMany({
    where: { elderId, status: "ACTIVE", caregiver: { status: "ACTIVE", deletedAt: null } },
    include: { caregiver: true },
    orderBy: { isPrimary: "desc" },
  });
  return rels.map((r) => r.caregiver);
}

async function activeTrustedContacts(elderId: string) {
  const rels = await prisma.trustedContactRelationship.findMany({
    where: { elderId, status: "ACTIVE", contactUser: { status: "ACTIVE", deletedAt: null } },
    include: { contactUser: true },
    orderBy: { isPrimaryEmergencyContact: "desc" },
  });
  return rels.map((r) => r.contactUser);
}

async function loadAlert(alertId: string) {
  const alert = await prisma.alert.findUnique({ where: { id: alertId }, include: { elder: { include: { user: { select: { name: true, id: true } } } } } });
  if (!alert) throw AppError.notFound("Alert not found.");
  return alert;
}

function publish(event: string, alert: Alert) {
  emitAlertEvent(alert.elderId, event, alert as unknown as Record<string, unknown> & { severity: AlertSeverity });
}

/** Trusted contacts may only reach CRITICAL/EMERGENCY alerts; anything else is reported as not found. */
async function assertAlertVisible(auth: AuthContext, alert: { elderId: string; severity: AlertSeverity }) {
  const access = await assertElderAccess(auth, alert.elderId);
  if (access.relation === "TRUSTED_CONTACT" && !isVisibleToTrustedContact(alert)) throw AppError.notFound("Alert not found.");
  return access;
}

async function projectForViewer<T extends { elderId: string }>(auth: AuthContext, access: ElderAccess, alert: T): Promise<T> {
  if (access.relation !== "TRUSTED_CONTACT") return alert;
  const vitalsConsent = await hasConsent(alert.elderId, auth.userId, "HEART_RATE");
  return toTrustedContactAlert(alert as unknown as Record<string, unknown>, { vitalsConsent }) as unknown as T;
}

export const AlertService = {
  /**
   * Single entry point for alerts from every source (device telemetry, SOS,
   * voice, staleness/missed-dose jobs). Persists, deduplicates, records the
   * timeline and starts the caregiver-notification workflow.
   */
  async createAlert(input: CreateAlertInput): Promise<Alert> {
    const elder = await prisma.elder.findUnique({ where: { id: input.elderId }, include: { user: true } });
    if (!elder) throw AppError.notFound("Elder not found.");

    const receivedAt = new Date();
    const detectedAt = input.detectedAt ?? receivedAt;

    let created: Alert | null = null;
    let existing: Alert | null = null;
    try {
      const result = await prisma.$transaction(async (tx) => {
        if (input.dedupeKey) {
          // Serializes concurrent triggers for the same logical incident across instances.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.dedupeKey}))`;
          const open = await tx.alert.findFirst({
            where: { elderId: input.elderId, dedupeKey: input.dedupeKey, status: { in: [...OPEN_STATUSES] } },
            orderBy: { detectedAt: "desc" },
          });
          if (open) return { open };
        }
        const alert = await tx.alert.create({
          data: {
            elderId: input.elderId,
            deviceId: input.deviceId ?? undefined,
            type: input.type,
            severity: input.severity,
            status: "DETECTED",
            sensorSnapshot: input.sensorSnapshot,
            riskInfo: input.riskInfo,
            dedupeKey: input.dedupeKey,
            sourceEventId: input.sourceEventId,
            detectedAt,
            receivedAt,
          },
        });
        await tx.alertTimelineEvent.create({
          data: {
            alertId: alert.id,
            eventType: "DETECTED",
            message: input.timelineNote ?? `${ALERT_LABEL[input.type]}.`,
            metadata: { detectedAt: detectedAt.toISOString(), receivedAt: receivedAt.toISOString(), sourceEventId: input.sourceEventId ?? null },
            createdAt: receivedAt,
          },
        });
        if (input.severity === "EMERGENCY") {
          await tx.emergency.create({ data: { alertId: alert.id, triggerSource: input.triggerSource ?? "ALGORITHM" } });
        }
        return { created: alert };
      });
      created = result.created ?? null;
      existing = result.open ?? null;
    } catch (err) {
      // Same device event replayed (e.g. overlapping pollers): return the alert that already exists.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && input.deviceId && input.sourceEventId) {
        const dup = await prisma.alert.findFirst({ where: { deviceId: input.deviceId, sourceEventId: input.sourceEventId } });
        if (dup) return dup;
      }
      throw err;
    }

    if (existing) {
      await addTimelineEvent(existing.id, "REPEATED_TRIGGER", `${ALERT_LABEL[input.type]} triggered again while this alert was open.`);
      return existing;
    }

    const alert = created as Alert;
    publish("alert.created", alert);

    const notified = await this.notifyCaregivers(alert.id);

    if (input.severity === "EMERGENCY") {
      await NotificationService.create({
        recipientUserId: elder.userId,
        alertId: alert.id,
        type: "EMERGENCY_CONFIRMATION",
        severity: "EMERGENCY",
        title: "Your caregiver is being alerted",
        body: "GCA is notifying your caregiver. If you need urgent medical help, call 112.",
      });
    }
    return notified ?? alert;
  },

  /**
   * Starts the caregiver-notification workflow. The acknowledgement deadline is
   * measured from the moment this workflow is initiated (caregiverNotifiedAt),
   * not from detection, and is stamped before any message is sent.
   */
  async notifyCaregivers(alertId: string): Promise<Alert | null> {
    const alert = await loadAlert(alertId);
    const notifiedAt = new Date();
    const caregivers = await activeCaregivers(alert.elderId);
    const autoEscalates = escalatesAutomatically(alert.severity);
    const { caregiverAckMs } = await escalationTimeoutsMs(alert.elderId);
    // With no caregiver to wait for, an emergency becomes due for escalation immediately.
    const ackDeadlineAt = autoEscalates ? (caregivers.length ? ackDeadlineFrom(notifiedAt, caregiverAckMs) : notifiedAt) : null;

    const claim = await prisma.alert.updateMany({
      where: { id: alertId, status: { in: [...ALLOWED_FROM.notify] } },
      data: { status: "NOTIFIED", currentEscalationTier: "TIER_2_CAREGIVER", caregiverNotifiedAt: notifiedAt, ackDeadlineAt },
    });
    if (claim.count !== 1) return null;

    await addTimelineEvent(
      alertId,
      "CAREGIVER_NOTIFICATION_STARTED",
      caregivers.length
        ? `Notifying ${caregivers.length} caregiver(s).${ackDeadlineAt ? ` Acknowledgement required within ${Math.round(caregiverAckMs / 1000)} seconds.` : ""}`
        : "No active caregiver is linked to this elder.",
      { metadata: { caregiverNotifiedAt: notifiedAt.toISOString(), ackDeadlineAt: ackDeadlineAt?.toISOString() ?? null }, at: notifiedAt },
    );

    const title = alertTitle(alert.type, alert.elder.user.name);
    const body = alert.severity === "EMERGENCY" ? "Immediate response required. Open the alert to acknowledge." : "Please review this alert.";
    for (const caregiver of caregivers) {
      try {
        await NotificationService.create({
          recipientUserId: caregiver.id,
          alertId,
          type: NOTIFICATION_TYPE_BY_ALERT_TYPE[alert.type],
          severity: alert.severity,
          title,
          body,
          ...(alert.severity === "EMERGENCY"
            ? { sms: { purpose: "CAREGIVER_ALERT" as const, idempotencyKey: `alert:${alertId}:CAREGIVER_ALERT:${caregiver.id}:SMS` } }
            : {}),
        });
      } catch (err) {
        // One recipient failing must never lose the alert or block the others.
        logger.error({ err, alertId, recipientUserId: caregiver.id }, "Failed to notify caregiver");
        await addTimelineEvent(alertId, "NOTIFICATION_ERROR", "Failed to create a caregiver notification; escalation continues.");
      }
    }

    const updated = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    publish("alert.updated", updated);
    return updated;
  },

  /** Escalation worker: escalates every emergency whose caregiver deadline has passed unacknowledged. */
  async escalateDue(now = new Date()): Promise<number> {
    const due = await prisma.alert.findMany({
      where: {
        status: { in: [...ALLOWED_FROM.escalateToTrustedContacts] },
        acknowledgedAt: null,
        trustedContactAcknowledgedAt: null,
        ackDeadlineAt: { lte: now },
      },
      select: { id: true },
      orderBy: { ackDeadlineAt: "asc" },
      take: 50,
    });
    let escalated = 0;
    for (const a of due) {
      try {
        if (await this.escalateToTrustedContacts(a.id, { reason: "TIMEOUT", now })) escalated++;
      } catch (err) {
        logger.error({ err, alertId: a.id }, "Escalation failed");
      }
    }
    return escalated;
  },

  /**
   * Caregiver tier → trusted-contact tier. The status change is a conditional
   * update: if a caregiver acknowledgement commits first, this matches zero
   * rows and nothing is sent. Exactly one worker instance wins the claim.
   */
  async escalateToTrustedContacts(alertId: string, opts: { reason: "TIMEOUT" | "MANUAL"; now?: Date; actorUserId?: string }) {
    const now = opts.now ?? new Date();
    const elderRef = await prisma.alert.findUnique({ where: { id: alertId }, select: { elderId: true } });
    const { trustedContactMs } = elderRef ? await escalationTimeoutsMs(elderRef.elderId) : { trustedContactMs: env.TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS };
    const tcDeadline = new Date(now.getTime() + trustedContactMs);
    const escalationData = {
      currentEscalationTier: "TIER_3_TRUSTED_CONTACT" as const,
      trustedContactNotifiedAt: now,
      trustedContactAckDeadlineAt: tcDeadline,
    };

    let claimed = 0;
    if (opts.reason === "TIMEOUT") {
      claimed = (
        await prisma.alert.updateMany({
          where: {
            id: alertId,
            status: { in: [...ALLOWED_FROM.escalateToTrustedContacts] },
            acknowledgedAt: null,
            trustedContactAcknowledgedAt: null,
            ackDeadlineAt: { lte: now },
          },
          data: { ...escalationData, status: "ESCALATED" },
        })
      ).count;
    } else {
      // Manual escalation: allowed before the deadline and after a caregiver acknowledged
      // (to loop in family). An acknowledged alert keeps its ACKNOWLEDGED status.
      claimed = (
        await prisma.alert.updateMany({
          where: { id: alertId, status: "NOTIFIED", trustedContactNotifiedAt: null },
          data: { ...escalationData, status: "ESCALATED" },
        })
      ).count;
      if (!claimed) {
        claimed = (
          await prisma.alert.updateMany({
            where: { id: alertId, status: "ACKNOWLEDGED", trustedContactNotifiedAt: null },
            data: escalationData,
          })
        ).count;
      }
    }
    if (claimed !== 1) return null;

    const alert = await loadAlert(alertId);
    await addTimelineEvent(
      alertId,
      opts.reason === "TIMEOUT" ? "CAREGIVER_UNRESPONSIVE" : "MANUAL_ESCALATION",
      opts.reason === "TIMEOUT"
        ? "No caregiver acknowledgement before the deadline. Escalating to trusted contacts."
        : "Caregiver escalated this alert to trusted contacts.",
      { actorUserId: opts.actorUserId, at: now },
    );

    const contacts = await activeTrustedContacts(alert.elderId);
    const title = `Emergency — ${alert.elder.user.name}`;
    const body =
      opts.reason === "TIMEOUT"
        ? `${ALERT_LABEL[alert.type]} for ${alert.elder.user.name} has not been acknowledged by the caregiver. Please respond.`
        : `${alert.elder.user.name}'s caregiver has asked you to help with: ${ALERT_LABEL[alert.type].toLowerCase()}.`;
    for (const contact of contacts) {
      try {
        await NotificationService.create({
          recipientUserId: contact.id,
          alertId,
          type: "EMERGENCY_ESCALATION",
          severity: "EMERGENCY",
          title,
          body,
          sms: { purpose: "TRUSTED_CONTACT_ESCALATION", idempotencyKey: `alert:${alertId}:TRUSTED_CONTACT_ESCALATION:${contact.id}:SMS` },
        });
      } catch (err) {
        logger.error({ err, alertId, recipientUserId: contact.id }, "Failed to notify trusted contact");
        await addTimelineEvent(alertId, "NOTIFICATION_ERROR", "Failed to create a trusted-contact notification.");
      }
    }
    await addTimelineEvent(
      alertId,
      "TRUSTED_CONTACTS_NOTIFIED",
      contacts.length ? `Notifying ${contacts.length} trusted contact(s).` : "No active trusted contact is linked; nobody further could be notified.",
      { metadata: { trustedContactAckDeadlineAt: tcDeadline.toISOString() } },
    );

    // Caregivers are told the alert escalated (in-app), so the inbox reflects reality.
    for (const caregiver of await activeCaregivers(alert.elderId)) {
      await NotificationService.create({
        recipientUserId: caregiver.id,
        alertId,
        type: "CAREGIVER_UNRESPONSIVE",
        severity: alert.severity,
        title: `Escalated — ${alert.elder.user.name}`,
        body: contacts.length ? "Trusted contacts have been notified." : "No trusted contact is linked to this elder.",
      }).catch((err) => logger.error({ err, alertId }, "Failed to notify caregiver of escalation"));
    }

    const emergency = await prisma.emergency.findUnique({ where: { alertId } });
    if (emergency) await prisma.emergency.update({ where: { id: emergency.id }, data: { escalatedToTrustedContactAt: now } });

    const updated = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    publish("alert.escalated", updated);
    return updated;
  },

  /**
   * Trusted contacts did not acknowledge either. GCA has no emergency-services
   * integration, so this records that the tier is due and tells everyone —
   * it never claims that emergency services were contacted.
   */
  async markEmergencyServicesDue(now = new Date()): Promise<number> {
    const due = await prisma.alert.findMany({
      where: {
        status: "ESCALATED",
        currentEscalationTier: "TIER_3_TRUSTED_CONTACT",
        acknowledgedAt: null,
        trustedContactAcknowledgedAt: null,
        trustedContactAckDeadlineAt: { lte: now },
      },
      select: { id: true },
      take: 50,
    });
    let marked = 0;
    for (const { id } of due) {
      const claim = await prisma.alert.updateMany({
        where: { id, status: "ESCALATED", currentEscalationTier: "TIER_3_TRUSTED_CONTACT", acknowledgedAt: null, trustedContactAcknowledgedAt: null },
        data: { currentEscalationTier: "TIER_4_EMERGENCY_SERVICES" },
      });
      if (claim.count !== 1) continue;
      marked++;
      const alert = await loadAlert(id);
      await addTimelineEvent(
        id,
        "EMERGENCY_SERVICES_DUE",
        "Nobody has acknowledged this emergency. GCA is NOT connected to emergency services and has not contacted them — call 112 if help is needed.",
        { at: now },
      );
      const recipients = [...(await activeCaregivers(alert.elderId)), ...(await activeTrustedContacts(alert.elderId))];
      for (const r of recipients) {
        await NotificationService.create({
          recipientUserId: r.id,
          alertId: id,
          type: "EMERGENCY_ESCALATION",
          severity: "EMERGENCY",
          title: `Still unacknowledged — ${alert.elder.user.name}`,
          body: "No one has acknowledged this emergency. Emergency services have not been contacted by GCA. Call 112 if needed.",
        }).catch((err) => logger.error({ err, alertId: id }, "Failed to send tier-4 notice"));
      }
      publish("alert.updated", await prisma.alert.findUniqueOrThrow({ where: { id } }));
    }
    return marked;
  },

  /**
   * Caregiver or trusted-contact acknowledgement. Acknowledging means "I am
   * responding" — it never resolves the alert. Atomic: if the escalation worker
   * claimed the alert first, a caregiver acknowledgement is still recorded
   * (status moves ESCALATED → ACKNOWLEDGED), but already-sent escalation
   * notifications are not recalled.
   */
  async acknowledge(auth: AuthContext, alertId: string) {
    const alert = await loadAlert(alertId);
    const access = await assertAlertVisible(auth, alert);
    if (access.relation !== "CAREGIVER" && access.relation !== "TRUSTED_CONTACT") {
      throw AppError.forbidden("Only caregivers and trusted contacts can acknowledge alerts.");
    }
    if (isTerminal(alert.status)) throw AppError.conflict("This alert has already been closed.");
    const now = new Date();

    if (access.relation === "CAREGIVER") {
      const claim = await prisma.alert.updateMany({
        where: { id: alertId, status: { in: [...ALLOWED_FROM.caregiverAcknowledge] }, acknowledgedAt: null },
        data: { status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedByUserId: auth.userId },
      });
      if (claim.count !== 1) return this.ackConflictOrCurrent(alertId, "caregiver");
      const late = alert.ackDeadlineAt && now > alert.ackDeadlineAt;
      await addTimelineEvent(
        alertId,
        "CAREGIVER_ACKNOWLEDGED",
        late ? "Caregiver acknowledged the alert (after the acknowledgement deadline)." : "Caregiver acknowledged the alert.",
        { actorUserId: auth.userId, at: now, metadata: { late: Boolean(late) } },
      );
    } else {
      let claim = await prisma.alert.updateMany({
        where: { id: alertId, status: { in: ["ESCALATING", "ESCALATED"] }, trustedContactAcknowledgedAt: null },
        data: { status: "ACKNOWLEDGED", trustedContactAcknowledgedAt: now, trustedContactAcknowledgedByUserId: auth.userId },
      });
      if (claim.count !== 1) {
        claim = await prisma.alert.updateMany({
          where: { id: alertId, status: { in: ["NOTIFIED", "ACKNOWLEDGED"] }, trustedContactAcknowledgedAt: null },
          data: { trustedContactAcknowledgedAt: now, trustedContactAcknowledgedByUserId: auth.userId },
        });
      }
      if (claim.count !== 1) return this.ackConflictOrCurrent(alertId, "trusted contact");
      await addTimelineEvent(alertId, "TRUSTED_CONTACT_ACKNOWLEDGED", "Trusted contact acknowledged and is responding. The alert remains open until resolved.", {
        actorUserId: auth.userId,
        at: now,
      });
      for (const caregiver of await activeCaregivers(alert.elderId)) {
        await NotificationService.create({
          recipientUserId: caregiver.id,
          alertId,
          type: "CAREGIVER_MESSAGE",
          severity: alert.severity,
          title: `Trusted contact responding — ${alert.elder.user.name}`,
          body: "A trusted contact acknowledged this alert. It is still open until resolved.",
        }).catch((err) => logger.error({ err, alertId }, "Failed to notify caregiver of trusted-contact ack"));
      }
    }

    await AuditService.record({ actorUserId: auth.userId, action: "alert.acknowledge", resourceType: "Alert", resourceId: alertId, metadata: { as: access.relation } });
    const updated = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    publish("alert.acknowledged", updated);
    return projectForViewer(auth, access, updated);
  },

  async ackConflictOrCurrent(alertId: string, who: string) {
    const current = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    if (isTerminal(current.status)) throw AppError.conflict("This alert has already been closed.");
    throw AppError.conflict(`This alert has already been acknowledged by a ${who}.`);
  },

  async close(auth: AuthContext, alertId: string, target: "RESOLVED" | "FALSE_POSITIVE", note?: string) {
    const alert = await loadAlert(alertId);
    await assertElderAccess(auth, alert.elderId, ["CAREGIVER"]);
    const now = new Date();
    const claim = await prisma.alert.updateMany({
      where: { id: alertId, status: { in: [...ALLOWED_FROM.resolve] } },
      data:
        target === "RESOLVED"
          ? { status: "RESOLVED", resolvedAt: now, resolvedByUserId: auth.userId, resolutionNote: note }
          : { status: "FALSE_POSITIVE", resolvedAt: now, resolvedByUserId: auth.userId, falsePositiveReason: note },
    });
    if (claim.count !== 1) throw AppError.conflict("This alert has already been closed.");

    await addTimelineEvent(
      alertId,
      target,
      target === "RESOLVED" ? (note ? `Resolved: ${note}` : "Resolved.") : note ? `Marked false positive: ${note}` : "Marked false positive.",
      { actorUserId: auth.userId, at: now },
    );
    await AuditService.record({
      actorUserId: auth.userId,
      action: target === "RESOLVED" ? "alert.resolve" : "alert.falsePositive",
      resourceType: "Alert",
      resourceId: alertId,
    });
    const updated = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    publish(target === "RESOLVED" ? "alert.resolved" : "alert.updated", updated);
    return updated;
  },

  /**
   * The elder says they are OK ("I did not fall" / "I'm OK, cancel help").
   * Closes an open FALL or SOS alert as CANCELLED, which also stops any
   * pending escalation, and tells everyone already notified to stand down.
   */
  async cancelByElder(auth: AuthContext, alertId: string) {
    const alert = await loadAlert(alertId);
    await assertElderAccess(auth, alert.elderId, ["SELF"]);
    if (!ELDER_CANCELLABLE_TYPES.includes(alert.type)) throw AppError.forbidden("Only fall and help alerts can be cancelled by the elder.");
    const now = new Date();
    const claim = await prisma.alert.updateMany({
      where: { id: alertId, status: { in: [...ALLOWED_FROM.elderCancel] } },
      data: { status: "CANCELLED", resolvedAt: now, resolvedByUserId: auth.userId, resolutionNote: "Elder reported they are OK." },
    });
    if (claim.count !== 1) throw AppError.conflict("This alert has already been closed.");

    await addTimelineEvent(alertId, "CANCELLED_BY_ELDER", `${alert.elder.user.name} reported they are OK and cancelled the alert.`, { actorUserId: auth.userId, at: now });
    await AuditService.record({ actorUserId: auth.userId, action: "alert.cancelByElder", resourceType: "Alert", resourceId: alertId });

    const recipients = [
      ...(alert.caregiverNotifiedAt ? await activeCaregivers(alert.elderId) : []),
      ...(alert.trustedContactNotifiedAt ? await activeTrustedContacts(alert.elderId) : []),
    ];
    for (const r of recipients) {
      try {
        await NotificationService.create({
          recipientUserId: r.id,
          alertId,
          type: NOTIFICATION_TYPE_BY_ALERT_TYPE[alert.type],
          severity: "INFORMATIONAL",
          title: `${alert.elder.user.name} says they are OK`,
          body: `${ALERT_LABEL[alert.type]} was cancelled by ${alert.elder.user.name}. No action is needed.`,
        });
      } catch (err) {
        logger.error({ err, alertId, recipientUserId: r.id }, "Failed to notify about elder cancellation");
      }
    }

    const updated = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
    publish("alert.resolved", updated);
    return updated;
  },

  resolve(auth: AuthContext, alertId: string, resolutionNote?: string) {
    return this.close(auth, alertId, "RESOLVED", resolutionNote);
  },

  markFalsePositive(auth: AuthContext, alertId: string, reason?: string) {
    return this.close(auth, alertId, "FALSE_POSITIVE", reason);
  },

  async list(
    auth: AuthContext,
    filters: { elderId?: string; status?: AlertStatus; severity?: AlertSeverity; type?: AlertType; open?: boolean; page: number; limit: number },
  ) {
    let elderIds: string[];
    if (auth.role === "CAREGIVER") {
      elderIds = (await prisma.caregiverRelationship.findMany({ where: { caregiverId: auth.userId, status: "ACTIVE" }, select: { elderId: true } })).map((r) => r.elderId);
    } else if (auth.role === "TRUSTED_CONTACT") {
      elderIds = (await prisma.trustedContactRelationship.findMany({ where: { contactUserId: auth.userId, status: "ACTIVE" }, select: { elderId: true } })).map((r) => r.elderId);
    } else if (auth.role === "ELDER") {
      const elder = await prisma.elder.findUnique({ where: { userId: auth.userId }, select: { id: true } });
      elderIds = elder ? [elder.id] : [];
    } else {
      throw AppError.forbidden("Administrators do not have access to elder alerts.");
    }

    if (filters.elderId && !elderIds.includes(filters.elderId)) {
      throw AppError.forbidden("You are not authorized to view alerts for this elder.");
    }

    const severityFilter =
      auth.role === "TRUSTED_CONTACT"
        ? { in: TRUSTED_CONTACT_VISIBLE_SEVERITIES.filter((s) => !filters.severity || s === filters.severity) }
        : filters.severity;

    const where: Prisma.AlertWhereInput = {
      elderId: filters.elderId ? filters.elderId : { in: elderIds },
      ...(filters.status ? { status: filters.status } : filters.open ? { status: { in: [...OPEN_STATUSES] } } : {}),
      ...(severityFilter ? { severity: severityFilter } : {}),
      ...(filters.type ? { type: filters.type } : {}),
      ...(auth.role === "TRUSTED_CONTACT" ? { OR: TRUSTED_CONTACT_ALERT_WHERE.OR } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.alert.findMany({
        where,
        orderBy: { detectedAt: "desc" },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        // Only the elder's display name: never medicalHistory/careNotes/address via the relation.
        include: { elder: { select: { id: true, user: { select: { name: true } } } } },
      }),
      prisma.alert.count({ where }),
    ]);

    if (auth.role !== "TRUSTED_CONTACT") return { items, total };

    const consented = new Set(
      (
        await prisma.consent.findMany({
          where: { granteeUserId: auth.userId, category: "HEART_RATE", isGranted: true, elderId: { in: elderIds } },
          select: { elderId: true },
        })
      ).map((c) => c.elderId),
    );
    return { items: items.map((a) => toTrustedContactAlert(a, { vitalsConsent: consented.has(a.elderId) })), total };
  },

  async get(auth: AuthContext, alertId: string) {
    const alert = await prisma.alert.findUnique({
      where: { id: alertId },
      include: {
        elder: { select: { id: true, user: { select: { name: true } } } },
        emergency: true,
        acknowledgedBy: { select: { id: true, name: true } },
        trustedContactAcknowledgedBy: { select: { id: true, name: true } },
        resolvedBy: { select: { id: true, name: true } },
      },
    });
    if (!alert) throw AppError.notFound("Alert not found.");
    const access = await assertAlertVisible(auth, alert);
    return projectForViewer(auth, access, alert);
  },

  async getTimeline(auth: AuthContext, alertId: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert) throw AppError.notFound("Alert not found.");
    await assertAlertVisible(auth, alert);
    return prisma.alertTimelineEvent.findMany({
      where: { alertId },
      orderBy: { createdAt: "asc" },
      select: { id: true, eventType: true, message: true, createdAt: true, actor: { select: { id: true, name: true, role: true } } },
    });
  },

  /** Delivery state per recipient. Trusted contacts see only their own deliveries. */
  async getDeliveries(auth: AuthContext, alertId: string) {
    const alert = await prisma.alert.findUnique({ where: { id: alertId } });
    if (!alert) throw AppError.notFound("Alert not found.");
    const access = await assertAlertVisible(auth, alert);
    return DeliveryService.listForAlert(alertId, access.relation === "TRUSTED_CONTACT" ? { recipientUserId: auth.userId } : {});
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
      timelineNote: source === "VOICE_SOS" ? "SOS requested by voice." : "SOS button pressed in the app.",
    });
  },

  async getActiveEmergency(auth: AuthContext, elderId: string) {
    const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    const alert = await prisma.alert.findFirst({
      where: { elderId, severity: "EMERGENCY", status: { in: [...OPEN_STATUSES] } },
      orderBy: { detectedAt: "desc" },
      include: { emergency: true },
    });
    return alert ? projectForViewer(auth, access, alert) : null;
  },

  async manualEscalate(auth: AuthContext, emergencyId: string) {
    const emergency = await prisma.emergency.findUnique({ where: { id: emergencyId }, include: { alert: true } });
    if (!emergency) throw AppError.notFound("Emergency not found.");
    await assertElderAccess(auth, emergency.alert.elderId, ["CAREGIVER"]);
    if (isTerminal(emergency.alert.status)) throw AppError.conflict("This emergency has already been closed.");

    const result = await this.escalateToTrustedContacts(emergency.alertId, { reason: "MANUAL", actorUserId: auth.userId });
    if (!result) throw AppError.conflict("Trusted contacts have already been notified for this emergency.");
    await AuditService.record({ actorUserId: auth.userId, action: "alert.manualEscalate", resourceType: "Alert", resourceId: emergency.alertId });
    return result;
  },
};
