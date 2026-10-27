import type { DeliveryStatus } from "@prisma/client";
import { env } from "../../config/env";
import type { SmsConfigStatus, SmsProvider, SmsPurpose, SmsSendRequest, SmsSendResult } from "./sms.provider";

/**
 * Exotel SMS adapter (https://developer.exotel.com/docs/sms-api/overview).
 *
 * Endpoint: POST https://<subdomain>/v1/Accounts/<sid>/Sms/send.json, HTTP Basic
 * auth with API key/token, form-encoded body (From, To, Body, DltEntityId,
 * DltTemplateId, StatusCallback, SmsType, CustomField).
 *
 * Status semantics (Exotel status-codes reference): `sent` is reported both for
 * DELIVERED_TO_HANDSET (20005) and DELIVERED_TO_OPERATOR (20006). Only the
 * former is mapped to DELIVERED; operator acceptance stays ACCEPTED.
 */

export function exotelTemplateId(purpose: SmsPurpose): string | undefined {
  return purpose === "CAREGIVER_ALERT" ? env.EXOTEL_DLT_TEMPLATE_ID_CAREGIVER_ALERT : env.EXOTEL_DLT_TEMPLATE_ID_ESCALATION;
}

/** Maps an Exotel Status/DetailedStatus pair onto the normalized delivery state. */
export function mapExotelStatus(status: string | undefined | null, detailedStatus?: string | null): DeliveryStatus {
  const s = (status ?? "").toLowerCase();
  const d = (detailedStatus ?? "").toUpperCase();
  if (s === "sent") return d === "DELIVERED_TO_HANDSET" ? "DELIVERED" : "ACCEPTED";
  if (s === "queued" || s === "sending" || s === "submitted") return "ACCEPTED";
  if (s === "failed" || s === "failed-dnd") return "FAILED";
  return "UNKNOWN";
}

/** Exotel failures worth retrying (temporary subscriber/operator/system problems). */
const RETRYABLE_DETAILED = new Set(["FAILED_SUBSCRIBER_UNAVAILABLE", "FAILED_OPERATOR_ERROR", "FAILED_SYSTEM_ERROR", "FAILED_EXPIRED"]);
export function isRetryableExotelFailure(detailedStatus?: string | null): boolean {
  return RETRYABLE_DETAILED.has((detailedStatus ?? "").toUpperCase());
}

function statusCallbackUrl(): string | undefined {
  if (!env.PUBLIC_BACKEND_URL || !env.SMS_WEBHOOK_SECRET) return undefined;
  const url = new URL(`${env.API_BASE_PATH}/webhooks/sms/exotel`, env.PUBLIC_BACKEND_URL);
  url.searchParams.set("token", env.SMS_WEBHOOK_SECRET);
  return url.toString();
}

export const ExotelSmsProvider: SmsProvider = {
  name: "exotel",

  configStatus(): SmsConfigStatus {
    const problems: string[] = [];
    if (!env.EXOTEL_API_KEY) problems.push("EXOTEL_API_KEY is not set.");
    if (!env.EXOTEL_API_TOKEN) problems.push("EXOTEL_API_TOKEN is not set.");
    if (!env.EXOTEL_ACCOUNT_SID) problems.push("EXOTEL_ACCOUNT_SID is not set.");
    if (!env.EXOTEL_SENDER_ID) problems.push("EXOTEL_SENDER_ID (DLT-approved header) is not set.");
    if (!env.EXOTEL_DLT_ENTITY_ID) problems.push("EXOTEL_DLT_ENTITY_ID is required for Indian destinations.");
    if (!env.EXOTEL_DLT_TEMPLATE_ID_CAREGIVER_ALERT) problems.push("EXOTEL_DLT_TEMPLATE_ID_CAREGIVER_ALERT is not set.");
    if (!env.EXOTEL_DLT_TEMPLATE_ID_ESCALATION) problems.push("EXOTEL_DLT_TEMPLATE_ID_ESCALATION is not set.");
    if (!env.PUBLIC_BACKEND_URL || !env.SMS_WEBHOOK_SECRET) {
      problems.push("PUBLIC_BACKEND_URL and SMS_WEBHOOK_SECRET are needed for delivery reports; without them status stays at ACCEPTED.");
    }
    const blocking = problems.filter((p) => !p.startsWith("PUBLIC_BACKEND_URL"));
    return { provider: "exotel", state: blocking.length ? "misconfigured" : "configured", problems };
  },

  async send(request: SmsSendRequest): Promise<SmsSendResult> {
    const templateId = exotelTemplateId(request.purpose);
    if (!env.EXOTEL_API_KEY || !env.EXOTEL_API_TOKEN || !env.EXOTEL_ACCOUNT_SID || !env.EXOTEL_SENDER_ID) {
      return { outcome: "NOT_CONFIGURED", error: "Exotel credentials or sender ID are not configured." };
    }
    if (!env.EXOTEL_DLT_ENTITY_ID || !templateId) {
      return { outcome: "NOT_CONFIGURED", error: `DLT entity/template ID missing for ${request.purpose}.` };
    }

    const body = new URLSearchParams({
      From: env.EXOTEL_SENDER_ID,
      To: request.to,
      Body: request.body,
      DltEntityId: env.EXOTEL_DLT_ENTITY_ID,
      DltTemplateId: templateId,
      SmsType: "transactional",
      Priority: "high",
      CustomField: request.reference,
    });
    const callback = statusCallbackUrl();
    if (callback) body.set("StatusCallback", callback);

    const url = `https://${env.EXOTEL_SUBDOMAIN}/v1/Accounts/${encodeURIComponent(env.EXOTEL_ACCOUNT_SID)}/Sms/send.json`;
    const auth = Buffer.from(`${env.EXOTEL_API_KEY}:${env.EXOTEL_API_TOKEN}`).toString("base64");

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: body.toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      // Network error or timeout: the provider may or may not have received it. Retrying is
      // safe because the recipient getting a duplicate emergency SMS is better than none.
      return { outcome: "FAILED", retryable: true, error: `Exotel request failed: ${(err as Error).name}` };
    }

    const json = (await response.json().catch(() => null)) as
      | { SMSMessage?: { Sid?: string; Status?: string; DetailedStatus?: string }; RestException?: { Message?: string } }
      | null;

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      const message = json?.RestException?.Message ?? `HTTP ${response.status}`;
      return { outcome: "FAILED", retryable, error: `Exotel rejected the request: ${message}`.slice(0, 300) };
    }

    const sid = json?.SMSMessage?.Sid ?? null;
    const providerStatus = json?.SMSMessage?.Status ?? null;
    const status = mapExotelStatus(providerStatus, json?.SMSMessage?.DetailedStatus);
    if (status === "FAILED") {
      return { outcome: "FAILED", retryable: isRetryableExotelFailure(json?.SMSMessage?.DetailedStatus), error: `Exotel status ${providerStatus}`, providerStatus };
    }
    return { outcome: "ACCEPTED", providerMessageId: sid, providerStatus, status: status === "UNKNOWN" ? "ACCEPTED" : status };
  },
};
