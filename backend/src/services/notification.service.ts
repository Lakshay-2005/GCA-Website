import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { emitToUser } from "../realtime/socket";
import { logger } from "../utils/logger";
import { DeliveryService } from "./delivery.service";
import type { SmsPurpose } from "../integrations/sms";
import type { AuthContext } from "../types/domain";
import type { AlertSeverity, NotificationChannel, NotificationType } from "@prisma/client";

interface CreateNotificationInput {
  /** Internal deterministic ID for replay-safe voice requests; never accepted from public input. */
  id?: string;
  recipientUserId: string;
  alertId?: string;
  type: NotificationType;
  severity?: AlertSeverity;
  channel?: NotificationChannel;
  title: string;
  body: string;
  /** Also queue an SMS (emergency paths). Delivery state is tracked separately and never assumed. */
  sms?: { purpose: SmsPurpose; idempotencyKey: string };
}

/**
 * In-app notifications plus optional external delivery.
 *
 * The in-app row is created with status CREATED: it exists in the recipient's
 * inbox and is pushed over the socket, but a socket emit is not proof anyone
 * saw it. It becomes OPENED when the recipient reads it. External channels
 * (SMS) have their own NotificationDelivery rows with provider-confirmed state.
 * Recipients are always resolved server-side, never accepted from the client.
 */
export const NotificationService = {
  async create(input: CreateNotificationInput) {
    if (input.id) {
      const existing = await prisma.notification.findUnique({ where: { id: input.id } });
      if (existing) return existing;
    }
    const notification = await prisma.notification.create({
      data: {
        id: input.id,
        recipientUserId: input.recipientUserId,
        alertId: input.alertId,
        type: input.type,
        severity: input.severity ?? "INFORMATIONAL",
        channel: input.channel ?? "IN_APP",
        title: input.title,
        body: input.body,
        status: "CREATED",
      },
    });

    emitToUser(input.recipientUserId, "notification.created", notification);

    if (input.sms) {
      const recipient = await prisma.user.findUnique({ where: { id: input.recipientUserId }, select: { phone: true } });
      const deliveryId = await DeliveryService.enqueueSms({
        notificationId: notification.id,
        alertId: input.alertId ?? null,
        recipientUserId: input.recipientUserId,
        recipientPhone: recipient?.phone ?? null,
        purpose: input.sms.purpose,
        idempotencyKey: input.sms.idempotencyKey,
      });
      // First attempt immediately; failures/retries are picked up by the delivery worker.
      void DeliveryService.attempt(deliveryId).catch((err) => logger.error({ err, deliveryId }, "Immediate SMS attempt failed"));
    }

    return notification;
  },

  async listForUser(auth: AuthContext, params: { page: number; limit: number; unreadOnly?: boolean }) {
    const where = { recipientUserId: auth.userId, ...(params.unreadOnly ? { isRead: false } : {}) };
    const [items, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.notification.count({ where }),
    ]);
    return { items, total };
  },

  async markRead(auth: AuthContext, notificationId: string) {
    const notification = await prisma.notification.findUnique({ where: { id: notificationId } });
    if (!notification || notification.recipientUserId !== auth.userId) {
      throw AppError.notFound("Notification not found.");
    }
    return prisma.notification.update({ where: { id: notificationId }, data: { isRead: true, readAt: new Date(), status: "OPENED" } });
  },

  async markAllRead(auth: AuthContext) {
    await prisma.notification.updateMany({
      where: { recipientUserId: auth.userId, isRead: false },
      data: { isRead: true, readAt: new Date(), status: "OPENED" },
    });
  },
};
