import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { emitToUser } from "../realtime/socket";
import { EmailAdapter } from "../integrations/notifications/notification.adapter";
import type { AuthContext } from "../types/domain";
import type { AlertSeverity, NotificationChannel, NotificationType } from "@prisma/client";

interface CreateNotificationInput {
  recipientUserId: string;
  alertId?: string;
  type: NotificationType;
  severity?: AlertSeverity;
  channel?: NotificationChannel;
  title: string;
  body: string;
}

/**
 * Notification creation/delivery/history (docs/14, docs/10 §14).
 * One Alert may fan out into several Notifications (docs/07 §9). Recipients
 * are always resolved server-side — never accepted from the client.
 */
export const NotificationService = {
  async create(input: CreateNotificationInput) {
    const notification = await prisma.notification.create({
      data: {
        recipientUserId: input.recipientUserId,
        alertId: input.alertId,
        type: input.type,
        severity: input.severity ?? "INFORMATIONAL",
        channel: input.channel ?? "IN_APP",
        title: input.title,
        body: input.body,
        status: "SENT",
      },
    });

    emitToUser(input.recipientUserId, "notification.created", notification);

    // Best-effort secondary delivery for high-severity events; failures never block the primary flow.
    if (input.severity === "EMERGENCY" || input.severity === "CRITICAL") {
      const recipient = await prisma.user.findUnique({ where: { id: input.recipientUserId } });
      if (recipient) {
        void EmailAdapter.send({ recipientEmail: recipient.email, title: input.title, body: input.body }).catch(() => undefined);
      }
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
    return prisma.notification.update({ where: { id: notificationId }, data: { isRead: true, readAt: new Date() } });
  },

  async markAllRead(auth: AuthContext) {
    await prisma.notification.updateMany({
      where: { recipientUserId: auth.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  },
};
