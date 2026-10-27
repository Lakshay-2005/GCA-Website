import { env, isProduction } from "../../config/env";
import { logger } from "../../utils/logger";
import { maskDestination } from "../../utils/phone";
import { ExotelSmsProvider } from "./exotel.provider";
import type { SmsProvider } from "./sms.provider";

/** Development/test provider: nothing leaves the server, and deliveries are recorded as SIMULATED. */
export const MockSmsProvider: SmsProvider = {
  name: "mock",
  configStatus: () => ({ provider: "mock", state: "simulated", problems: ["SMS is simulated; no real messages are sent."] }),
  async send(request) {
    // Never log message bodies in production; in development the body helps verify templates.
    logger.info(
      { to: maskDestination(request.to), purpose: request.purpose, ...(isProduction ? {} : { body: request.body }) },
      "[sms:mock] simulated SMS (not sent)",
    );
    return { outcome: "SIMULATED" };
  },
};

/** Explicitly disabled: every SMS is recorded as NOT_CONFIGURED so the gap is visible. */
export const DisabledSmsProvider: SmsProvider = {
  name: "none",
  configStatus: () => ({ provider: "none", state: "disabled", problems: ["SMS delivery is disabled (NOTIFICATION_SMS_PROVIDER=none)."] }),
  async send() {
    return { outcome: "NOT_CONFIGURED", error: "SMS delivery is disabled." };
  },
};

let override: SmsProvider | null = null;

/** Test hook: replace the provider (e.g. with a failing fake). Pass null to restore. */
export function setSmsProviderForTests(provider: SmsProvider | null) {
  override = provider;
}

export function getSmsProvider(): SmsProvider {
  if (override) return override;
  switch (env.NOTIFICATION_SMS_PROVIDER) {
    case "exotel":
      return ExotelSmsProvider;
    case "none":
      return DisabledSmsProvider;
    case "mock":
    default:
      return MockSmsProvider;
  }
}

export type { SmsProvider, SmsPurpose, SmsSendRequest, SmsSendResult } from "./sms.provider";
