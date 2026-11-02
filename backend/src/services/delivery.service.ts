import { Prisma, type DeliveryStatus } from "@prisma/client";
import { prisma } from "../db/prisma";
import { env } from "../config/env";
import { logger } from "../utils/logger";
import { maskDestination, normalizePhone } from "../utils/phone";
import { getSmsProvider, type SmsPurpose } from "../integrations/sms";
import { renderSms } from "../integrations/sms/templates";
import { addTimelineEvent } from "./alertTimeline";
import { emitCareEvent } from "../realtime/socket";

const LOCK_MS = 30_000;
const CLAIMABLE: DeliveryStatus[] = ["QUEUED", "RETRYING", "ATTEMPTED"];

/**
 * Status precedence for provider callbacks. A callback may only move a
 * delivery to an equal-or-later state, so retried or out-of-order webhooks
 * cannot regress DELIVERED back to ACCEPTED.
 */
const CALLBACK_ALLOWED_FROM: Record<"ACCEPTED" | "DELIVERED" | "FAILED", DeliveryStatus[]> = {
  ACCEPTED: ["QUEUED", "ATTEMPTED", "UNKNOWN", "RETRYING"],
  DELIVERED: ["QUEUED", "ATTEMPTED", "ACCEPTED", "UNKNOWN", "RETRYING", "FAILED"],
  FAILED: ["QUEUED", "ATTEMPTED", "ACCEPTED", "UNKNOWN"],
};

export function retryDelayMs(attempt: number, baseMs = env.NOTIFICATION_RETRY_BASE_MS): number {
  // attempt is 1-based: 1 → base, 2 → 2×base, 3 → 4×base, capped at 10 minutes.
  return Math.min(baseMs * 2 ** Math.max(0, attempt - 1), 10 * 60 * 1000);
}

function deliveryView(d: {
  id: string;
  channel: string;
  provider: string;
  purpose: string;
  destination: string | null;
  status: DeliveryStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  providerStatus: string | null;
  acceptedAt: Date | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
  lastAttemptAt: Date | null;
  nextAttemptAt: Date;
  createdAt: Date;
  recipientUserId: string;
  recipient?: { name: string; role: string } | null;
}) {
  return {
    id: d.id,
    channel: d.channel,
    provider: d.provider,
    purpose: d.purpose,
    destination: maskDestination(d.destination),
    status: d.status,
    attempts: d.attempts,
    maxAttempts: d.maxAttempts,
    lastError: d.lastError,
    providerStatus: d.providerStatus,
    acceptedAt: d.acceptedAt,
    deliveredAt: d.deliveredAt,
    failedAt: d.failedAt,
    lastAttemptAt: d.lastAttemptAt,
    nextAttemptAt: ["QUEUED", "RETRYING"].includes(d.status) ? d.nextAttemptAt : null,
    createdAt: d.createdAt,
    recipientUserId: d.recipientUserId,
    recipientName: d.recipient?.name ?? null,
    recipientRole: d.recipient?.role ?? null,
  };
}
export type DeliveryView = ReturnType<typeof deliveryView>;

async function emitDeliveryUpdate(deliveryId: string) {
  const d = await prisma.notificationDelivery.findUnique({ where: { id: deliveryId }, include: { alert: true, recipient: true } });
  if (d?.alert) emitCareEvent(d.alert.elderId, "delivery.updated", { alertId: d.alertId, delivery: deliveryView(d) });
}

export const DeliveryService = {
  /**
   * Queues one SMS for a notification. Idempotent: the same key never creates
   * a second row, so retried jobs or overlapping workers cannot double-send.
   * Returns the delivery id (new or existing).
   */
  async enqueueSms(input: {
    notificationId: string;
    alertId?: string | null;
    recipientUserId: string;
    recipientPhone: string | null;
    purpose: SmsPurpose;
    idempotencyKey: string;
  }): Promise<string> {
    const provider = getSmsProvider();
    const destination = normalizePhone(input.recipientPhone, env.SMS_DEFAULT_COUNTRY_CODE);
    try {
      const created = await prisma.notificationDelivery.create({
        data: {
          notificationId: input.notificationId,
          alertId: input.alertId ?? undefined,
          recipientUserId: input.recipientUserId,
          channel: "SMS",
          provider: provider.name,
          purpose: input.purpose,
          destination,
          idempotencyKey: input.idempotencyKey,
          maxAttempts: env.NOTIFICATION_MAX_ATTEMPTS,
          ...(destination
            ? {}
            : { status: "FAILED" as const, failedAt: new Date(), lastError: "Recipient has no valid phone number on file." }),
        },
      });
      if (!destination && input.alertId) {
        await addTimelineEvent(input.alertId, "DELIVERY_FAILED", "SMS could not be sent: recipient has no valid phone number.", {
          metadata: { deliveryId: created.id, recipientUserId: input.recipientUserId },
        });
      }
      return created.id;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const existing = await prisma.notificationDelivery.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
        if (existing) return existing.id;
      }
      throw err;
    }
  },

  /**
   * Claims and performs one attempt. The claim is a conditional update, so when
   * several workers race for the same row exactly one proceeds.
   */
  async attempt(deliveryId: string): Promise<void> {
    const now = new Date();
    const claim = await prisma.notificationDelivery.updateMany({
      where: {
        id: deliveryId,
        status: { in: CLAIMABLE },
        nextAttemptAt: { lte: now },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      data: { status: "ATTEMPTED", attempts: { increment: 1 }, lockedUntil: new Date(now.getTime() + LOCK_MS), lastAttemptAt: now },
    });
    if (claim.count !== 1) return;

    const delivery = await prisma.notificationDelivery.findUnique({
      where: { id: deliveryId },
      include: { alert: { include: { elder: { include: { user: { select: { name: true } } } } } } },
    });
    if (!delivery) return;

    // A previous attempt that crashed mid-send can be reclaimed; stop once attempts are exhausted.
    if (delivery.attempts > delivery.maxAttempts) {
      await prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: { status: "UNKNOWN", lockedUntil: null, lastError: "Attempt outcome unknown (worker interrupted); retries exhausted." },
      });
      await emitDeliveryUpdate(deliveryId);
      return;
    }

    const provider = getSmsProvider();
    const body = renderSms(delivery.purpose as SmsPurpose, {
      alertType: delivery.alert?.type ?? "SYSTEM",
      elderName: delivery.alert?.elder.user.name ?? "",
      reference: delivery.alertId ?? delivery.id,
      customTemplate:
        delivery.purpose === "CAREGIVER_ALERT"
          ? delivery.alert?.elder.caregiverSmsTemplate
          : delivery.purpose === "TRUSTED_CONTACT_ESCALATION"
            ? delivery.alert?.elder.trustedContactSmsTemplate
            : null,
    });

    let result;
    try {
      result = await provider.send({ to: delivery.destination ?? "", body, purpose: delivery.purpose as SmsPurpose, reference: delivery.id });
    } catch (err) {
      logger.warn({ err, deliveryId }, "SMS provider threw");
      result = { outcome: "FAILED" as const, retryable: true, error: "Provider error." };
    }

    const done = new Date();
    switch (result.outcome) {
      case "SIMULATED":
        await prisma.notificationDelivery.update({
          where: { id: deliveryId },
          data: { status: "SIMULATED", provider: provider.name, lockedUntil: null, lastError: null },
        });
        break;
      case "NOT_CONFIGURED":
        await prisma.notificationDelivery.update({
          where: { id: deliveryId },
          data: { status: "NOT_CONFIGURED", provider: provider.name, lockedUntil: null, failedAt: done, lastError: result.error },
        });
        if (delivery.alertId) {
          await addTimelineEvent(delivery.alertId, "DELIVERY_NOT_CONFIGURED", `SMS not sent: ${result.error}`, { metadata: { deliveryId } });
        }
        break;
      case "ACCEPTED":
        await prisma.notificationDelivery.update({
          where: { id: deliveryId },
          data: {
            status: result.status,
            provider: provider.name,
            providerMessageId: result.providerMessageId,
            providerStatus: result.providerStatus,
            acceptedAt: done,
            ...(result.status === "DELIVERED" ? { deliveredAt: done } : {}),
            lockedUntil: null,
            lastError: null,
          },
        });
        break;
      case "FAILED": {
        const canRetry = result.retryable && delivery.attempts < delivery.maxAttempts;
        await prisma.notificationDelivery.update({
          where: { id: deliveryId },
          data: canRetry
            ? {
                status: "RETRYING",
                nextAttemptAt: new Date(done.getTime() + retryDelayMs(delivery.attempts)),
                lockedUntil: null,
                lastError: result.error,
                providerStatus: result.providerStatus ?? null,
              }
            : { status: "FAILED", failedAt: done, lockedUntil: null, lastError: result.error, providerStatus: result.providerStatus ?? null },
        });
        if (delivery.alertId) {
          await addTimelineEvent(
            delivery.alertId,
            canRetry ? "DELIVERY_RETRYING" : "DELIVERY_FAILED",
            canRetry
              ? `SMS attempt ${delivery.attempts} failed; retrying.`
              : `SMS delivery failed after ${delivery.attempts} attempt(s): ${result.error}`,
            { metadata: { deliveryId } },
          );
        }
        break;
      }
    }
    await emitDeliveryUpdate(deliveryId);
  },

  /** Worker entry point: attempts every due delivery (bounded batch). */
  async processDue(limit = 50): Promise<number> {
    const now = new Date();
    const due = await prisma.notificationDelivery.findMany({
      where: {
        status: { in: CLAIMABLE },
        nextAttemptAt: { lte: now },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      select: { id: true },
      orderBy: { nextAttemptAt: "asc" },
      take: limit,
    });
    for (const d of due) {
      await this.attempt(d.id).catch((err) => logger.error({ err, deliveryId: d.id }, "Delivery attempt failed"));
    }
    return due.length;
  },

  /**
   * Applies a provider delivery report. Idempotent and monotonic: duplicate
   * callbacks are no-ops and a late "accepted" never overwrites "delivered".
   * Returns false when the message id is unknown.
   */
  async applyProviderStatus(input: {
    provider: string;
    providerMessageId: string;
    status: DeliveryStatus;
    providerStatus: string | null;
    retryable?: boolean;
  }): Promise<boolean> {
    const delivery = await prisma.notificationDelivery.findUnique({ where: { providerMessageId: input.providerMessageId } });
    if (!delivery || delivery.provider !== input.provider) return false;

    const target = input.status;
    if (target !== "ACCEPTED" && target !== "DELIVERED" && target !== "FAILED") {
      await prisma.notificationDelivery.updateMany({
        where: { id: delivery.id, status: { in: ["ATTEMPTED", "ACCEPTED"] } },
        data: { providerStatus: input.providerStatus },
      });
      return true;
    }

    const now = new Date();
    let data: Prisma.NotificationDeliveryUpdateManyMutationInput;
    let finalStatus: DeliveryStatus = target;
    if (target === "DELIVERED") {
      data = { status: "DELIVERED", deliveredAt: now, providerStatus: input.providerStatus, lastError: null };
    } else if (target === "FAILED") {
      const canRetry = Boolean(input.retryable) && delivery.attempts < delivery.maxAttempts;
      finalStatus = canRetry ? "RETRYING" : "FAILED";
      data = canRetry
        ? {
            status: "RETRYING",
            nextAttemptAt: new Date(now.getTime() + retryDelayMs(delivery.attempts)),
            providerStatus: input.providerStatus,
            lastError: `Provider reported ${input.providerStatus ?? "failure"}.`,
            // Next attempt is a new provider message.
            providerMessageId: null,
          }
        : { status: "FAILED", failedAt: now, providerStatus: input.providerStatus, lastError: `Provider reported ${input.providerStatus ?? "failure"}.` };
    } else {
      data = { status: "ACCEPTED", providerStatus: input.providerStatus };
    }

    const res = await prisma.notificationDelivery.updateMany({
      where: { id: delivery.id, status: { in: CALLBACK_ALLOWED_FROM[target] } },
      data,
    });
    if (res.count === 1) {
      if (delivery.alertId && (finalStatus === "DELIVERED" || finalStatus === "FAILED" || finalStatus === "RETRYING")) {
        const msg =
          finalStatus === "DELIVERED"
            ? "Provider confirmed SMS delivery to the handset."
            : finalStatus === "RETRYING"
              ? `Provider reported a temporary failure (${input.providerStatus}); retrying.`
              : `Provider reported SMS delivery failure (${input.providerStatus}).`;
        await addTimelineEvent(delivery.alertId, `DELIVERY_${finalStatus}`, msg, { metadata: { deliveryId: delivery.id } });
      }
      await emitDeliveryUpdate(delivery.id);
    }
    return true;
  },

  async listForAlert(alertId: string, opts: { recipientUserId?: string } = {}) {
    const rows = await prisma.notificationDelivery.findMany({
      where: { alertId, ...(opts.recipientUserId ? { recipientUserId: opts.recipientUserId } : {}) },
      include: { recipient: { select: { name: true, role: true } } },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(deliveryView);
  },

  /** Counts by status over a window — used by admin health (no message content, no destinations). */
  async summary(sinceMs = 24 * 60 * 60 * 1000) {
    const rows = await prisma.notificationDelivery.groupBy({
      by: ["status"],
      where: { createdAt: { gte: new Date(Date.now() - sinceMs) } },
      _count: true,
    });
    return Object.fromEntries(rows.map((r) => [r.status, r._count])) as Partial<Record<DeliveryStatus, number>>;
  },
};
