import express, { Router } from "express";
import { timingSafeEqual } from "crypto";
import { env } from "../../config/env";
import { asyncHandler } from "../../utils/asyncHandler";
import { logger } from "../../utils/logger";
import { webhookRateLimiter } from "../../middleware/rateLimit.middleware";
import { DeliveryService } from "../../services/delivery.service";
import { isRetryableExotelFailure, mapExotelStatus } from "../../integrations/sms/exotel.provider";

const router = Router();

function tokenMatches(provided: unknown): boolean {
  const expected = env.SMS_WEBHOOK_SECRET;
  if (!expected || typeof provided !== "string") return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Exotel SMS StatusCallback (form-encoded: SmsSid, Status, DetailedStatus,
 * DetailedStatusCode, DateSent, CustomField). Exotel documents no request
 * signature, so authenticity rests on a high-entropy secret in the callback URL
 * (SMS_WEBHOOK_SECRET) compared in constant time; keep the backend on HTTPS so
 * the secret is not exposed in transit. Processing is idempotent: Exotel may
 * retry callbacks, and duplicates are no-ops. Message content is never logged.
 */
router.post(
  "/sms/exotel",
  webhookRateLimiter,
  express.urlencoded({ extended: false, limit: "16kb" }),
  asyncHandler(async (req, res) => {
    if (env.NOTIFICATION_SMS_PROVIDER !== "exotel" || !tokenMatches(req.query.token)) {
      res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: "Not found." } });
      return;
    }
    const body = req.body as Record<string, string | undefined>;
    const sid = body.SmsSid;
    if (!sid) {
      res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message: "SmsSid is required." } });
      return;
    }
    const status = mapExotelStatus(body.Status, body.DetailedStatus);
    const known = await DeliveryService.applyProviderStatus({
      provider: "exotel",
      providerMessageId: sid,
      status,
      providerStatus: [body.Status, body.DetailedStatus].filter(Boolean).join("/") || null,
      retryable: isRetryableExotelFailure(body.DetailedStatus),
    });
    if (!known) logger.warn({ sid }, "Exotel callback for unknown message id");
    // Always 200 for authenticated callbacks so the provider stops retrying.
    res.json({ success: true });
  }),
);

export default router;
