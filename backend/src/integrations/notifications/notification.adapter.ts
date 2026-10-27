import { env } from "../../config/env";
import { logger } from "../../utils/logger";

export interface OutboundNotification {
  recipientEmail?: string | null;
  recipientPhone?: string | null;
  title: string;
  body: string;
}

export interface NotificationChannelAdapter {
  send(notification: OutboundNotification): Promise<{ delivered: boolean }>;
}

/**
 * Mock channel adapters (docs/10 §26, docs/14 §20).
 * Real providers (SendGrid, Twilio, FCM, ...) can be swapped in later without
 * touching NotificationService or any calling code — only this module changes.
 */
const mockAdapter: NotificationChannelAdapter = {
  async send(notification) {
    logger.info({ notification }, "[mock-notification-channel] delivering notification");
    return { delivered: true };
  },
};

export const EmailAdapter: NotificationChannelAdapter = env.NOTIFICATION_EMAIL_PROVIDER === "mock" ? mockAdapter : mockAdapter;
export const SmsAdapter: NotificationChannelAdapter = env.NOTIFICATION_SMS_PROVIDER === "mock" ? mockAdapter : mockAdapter;
export const PushAdapter: NotificationChannelAdapter = mockAdapter;
