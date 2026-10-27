import { isProduction } from "../../config/env";
import { logger } from "../../utils/logger";
import { maskDestination } from "../../utils/phone";

export interface OutboundEmail {
  recipientEmail: string;
  title: string;
  body: string;
}

export interface EmailChannelAdapter {
  /** "simulated" means nothing was sent. There is no real email provider yet. */
  send(email: OutboundEmail): Promise<{ outcome: "SIMULATED" }>;
}

/**
 * Email is simulated only (NOTIFICATION_EMAIL_PROVIDER=mock). In development
 * the body is logged so password-reset links can be used locally; in
 * production the body (which may contain a reset token) is never logged.
 * Emergency notifications use SMS (integrations/sms), not email.
 */
export const EmailAdapter: EmailChannelAdapter = {
  async send(email) {
    logger.info(
      { to: maskDestination(email.recipientEmail), title: email.title, ...(isProduction ? {} : { body: email.body }) },
      "[email:mock] simulated email (not sent)",
    );
    return { outcome: "SIMULATED" };
  },
};
