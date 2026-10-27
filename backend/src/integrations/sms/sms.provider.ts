import type { DeliveryStatus } from "@prisma/client";

export type SmsPurpose = "CAREGIVER_ALERT" | "TRUSTED_CONTACT_ESCALATION";

export interface SmsSendRequest {
  /** E.164 destination. */
  to: string;
  body: string;
  purpose: SmsPurpose;
  /** Our delivery id, echoed back by providers that support a custom reference. */
  reference: string;
}

export type SmsSendResult =
  /** Provider accepted the request. NOT proof of handset delivery. */
  | { outcome: "ACCEPTED"; providerMessageId: string | null; providerStatus: string | null; status: DeliveryStatus }
  /** Development mode: nothing was sent. */
  | { outcome: "SIMULATED" }
  | { outcome: "NOT_CONFIGURED"; error: string }
  | { outcome: "FAILED"; retryable: boolean; error: string; providerStatus?: string | null };

export interface SmsConfigStatus {
  provider: string;
  /** "simulated" | "configured" | "misconfigured" | "disabled" */
  state: "simulated" | "configured" | "misconfigured" | "disabled";
  problems: string[];
}

export interface SmsProvider {
  readonly name: string;
  configStatus(): SmsConfigStatus;
  send(request: SmsSendRequest): Promise<SmsSendResult>;
}
