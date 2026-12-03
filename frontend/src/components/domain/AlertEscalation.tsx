"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle, Clock, History, MessageSquare, PhoneOff, ShieldCheck } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { DELIVERY_STATUS_META } from "@/lib/severity";
import { cn } from "@/lib/utils";
import { dayTime as formatDateTime, dayTime as formatTime } from "@/lib/labels";
import type { Alert, AlertDelivery, AlertTimelineEvent } from "@/types/api";

const CLOSED = ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"];

/** Seconds left until `deadline`, ticking once per second (no animation; reduced-motion safe). */
function useCountdown(deadline: string | null | undefined, active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline || !active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline, active]);
  if (!deadline) return null;
  return Math.ceil((new Date(deadline).getTime() - now) / 1000);
}

type StepState = "done" | "active" | "pending" | "skipped";

function Step({ state, title, detail }: { state: StepState; title: string; detail?: React.ReactNode }) {
  const Icon = state === "done" ? CheckCircle2 : state === "active" ? Clock : Circle;
  return (
    <li className="flex gap-3">
      <Icon
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          state === "done" && "text-success",
          state === "active" && "text-warning",
          (state === "pending" || state === "skipped") && "text-neutral-300",
        )}
        strokeWidth={2.25}
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className={cn("text-secondary font-semibold", state === "pending" || state === "skipped" ? "text-neutral-500" : "text-neutral-900")}>{title}</p>
        {detail && <div className="text-caption text-neutral-600">{detail}</div>}
      </div>
    </li>
  );
}

/**
 * Escalation progress built only from recorded timestamps. Each step says what
 * actually happened; the final tier states plainly that GCA has no
 * emergency-services integration.
 */
export function EscalationPanel({ alert }: { alert: Alert }) {
  const closed = CLOSED.includes(alert.status);
  const awaitingCaregiver = !closed && !alert.acknowledgedAt && !alert.trustedContactNotifiedAt && Boolean(alert.ackDeadlineAt);
  const remaining = useCountdown(alert.ackDeadlineAt, awaitingCaregiver);
  const tier4 = alert.currentEscalationTier === "TIER_4_EMERGENCY_SERVICES";

  return (
    <Card>
      <CardHeader title="Escalation" icon={ShieldCheck} subtitle={alert.severity === "EMERGENCY" ? "Caregiver → trusted contact" : "Caregiver only (no automatic escalation)"} />
      <ol className="flex flex-col gap-3">
        <Step
          state="done"
          title="Event detected"
          detail={
            <>
              Detected {formatDateTime(alert.detectedAt)}
              {alert.receivedAt && alert.receivedAt !== alert.detectedAt && <> · received {formatTime(alert.receivedAt)}</>}
            </>
          }
        />
        <Step
          state={alert.acknowledgedAt ? "done" : alert.caregiverNotifiedAt ? (closed ? "skipped" : "active") : "pending"}
          title={alert.acknowledgedAt ? `Caregiver acknowledged${alert.acknowledgedBy ? ` (${alert.acknowledgedBy.name})` : ""}` : "Caregiver notified"}
          detail={
            alert.acknowledgedAt ? (
              formatDateTime(alert.acknowledgedAt)
            ) : alert.caregiverNotifiedAt ? (
              <>
                Notified {formatTime(alert.caregiverNotifiedAt)}
                {alert.ackDeadlineAt && (
                  <span aria-live="polite">
                    {" · "}
                    {awaitingCaregiver && remaining !== null
                      ? remaining > 0
                        ? `${remaining}s left to acknowledge`
                        : "deadline passed — escalating"
                      : `deadline ${formatTime(alert.ackDeadlineAt)}`}
                  </span>
                )}
              </>
            ) : (
              "Not started"
            )
          }
        />
        {alert.severity === "EMERGENCY" && (
          <Step
            state={alert.trustedContactAcknowledgedAt ? "done" : alert.trustedContactNotifiedAt ? (closed ? "skipped" : "active") : "pending"}
            title={
              alert.trustedContactAcknowledgedAt
                ? `Trusted contact responding${alert.trustedContactAcknowledgedBy ? ` (${alert.trustedContactAcknowledgedBy.name})` : ""}`
                : alert.trustedContactNotifiedAt
                  ? "Trusted contacts notified"
                  : "Trusted contacts (if the caregiver does not acknowledge)"
            }
            detail={
              alert.trustedContactAcknowledgedAt
                ? `Acknowledged ${formatDateTime(alert.trustedContactAcknowledgedAt)} — the alert stays open until resolved.`
                : alert.trustedContactNotifiedAt
                  ? `Notified ${formatTime(alert.trustedContactNotifiedAt)}`
                  : undefined
            }
          />
        )}
        {alert.severity === "EMERGENCY" && (
          <li className="flex gap-3">
            <PhoneOff className={cn("mt-0.5 h-4 w-4 shrink-0", tier4 ? "text-emergency" : "text-neutral-300")} strokeWidth={2.25} aria-hidden="true" />
            <div>
              <p className={cn("text-secondary font-semibold", tier4 ? "text-emergency" : "text-neutral-500")}>
                {tier4 ? "Nobody has acknowledged — call 112 if help is needed" : "Emergency services"}
              </p>
              <p className="text-caption text-neutral-600">GCA is not connected to emergency services and never contacts them automatically.</p>
            </div>
          </li>
        )}
        <Step
          state={closed ? "done" : "pending"}
          title={alert.status === "FALSE_POSITIVE" ? "Marked false positive" : alert.status === "RESOLVED" ? "Resolved" : "Resolution"}
          detail={
            closed ? (
              <>
                {alert.resolvedAt && formatDateTime(alert.resolvedAt)}
                {alert.resolvedBy && ` by ${alert.resolvedBy.name}`}
                {(alert.resolutionNote || alert.falsePositiveReason) && ` — ${alert.resolutionNote ?? alert.falsePositiveReason}`}
              </>
            ) : (
              "Open until a caregiver resolves it"
            )
          }
        />
      </ol>
    </Card>
  );
}

export function DeliveryList({ deliveries, title = "SMS delivery" }: { deliveries: AlertDelivery[]; title?: string }) {
  return (
    <Card>
      <CardHeader title={title} icon={MessageSquare} subtitle="Status as reported by the SMS provider" />
      {deliveries.length === 0 ? (
        <p className="text-secondary text-neutral-500">No SMS was sent for this alert (in-app notification only).</p>
      ) : (
        <ul className="flex flex-col divide-y divide-neutral-100">
          {deliveries.map((d) => {
            const meta = DELIVERY_STATUS_META[d.status];
            return (
              <li key={d.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-secondary font-medium text-neutral-900">
                    {d.recipientName ?? "Recipient"}{" "}
                    <span className="font-normal text-neutral-500">
                      · {d.recipientRole === "TRUSTED_CONTACT" ? "trusted contact" : "caregiver"} · {d.destination ?? "no number"}
                    </span>
                  </p>
                  <p className="text-caption text-neutral-500">
                    {meta.description}
                    {d.attempts > 0 && ` Attempts: ${d.attempts}/${d.maxAttempts}.`}
                    {d.lastError && ` ${d.lastError}`}
                  </p>
                </div>
                <Badge icon={meta.icon} label={meta.label} className={cn("shrink-0 self-start sm:self-center", meta.badgeClass)} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function AlertTimeline({ events }: { events: AlertTimelineEvent[] | null }) {
  return (
    <Card>
      <CardHeader title="Timeline" icon={History} />
      {!events?.length ? (
        <p className="text-secondary text-neutral-500">No timeline entries yet.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {events.map((event) => (
            <li key={event.id} className="border-l-2 border-neutral-200 pl-3">
              <p className="text-caption text-neutral-500">
                <time dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time>
                {event.actor && ` · ${event.actor.name}`}
              </p>
              <p className="text-body text-neutral-800">{event.message}</p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
