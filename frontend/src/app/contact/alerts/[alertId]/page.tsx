"use client";

import { useCallback, useState } from "react";
import { CheckCheck, Info, PhoneCall } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { SeverityBadge } from "@/components/ui/StatusIndicator";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { AlertTimeline, DeliveryList, EscalationPanel } from "@/components/domain/AlertEscalation";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/ui/PageHeader";
import { ALERT_TYPE_LABEL, alertStage, dayTime } from "@/lib/labels";
import type { Alert, AlertDelivery, AlertTimelineEvent } from "@/types/api";

const CLOSED = ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"];

/**
 * Trusted-contact alert view: what happened, who is responding, and two real
 * actions — acknowledge ("I am responding") and contact the caregiver.
 * Acknowledging never resolves the emergency; only a caregiver can close it.
 */
export default function ContactAlertDetailsPage({ params }: { params: { alertId: string } }) {
  const { alertId } = params;
  const { data: alert, isLoading, error, reload } = useFetch<Alert>(() => AlertApi.get(alertId), [alertId]);
  const { data: timeline, reload: reloadTimeline } = useFetch<AlertTimelineEvent[]>(() => AlertApi.timeline(alertId), [alertId]);
  const { data: deliveries, reload: reloadDeliveries } = useFetch<AlertDelivery[]>(() => AlertApi.deliveries(alertId), [alertId]);
  const { showToast } = useToast();
  const [busy, setBusy] = useState<"ack" | "contact" | null>(null);

  const refreshAll = useCallback(() => {
    reload();
    reloadTimeline();
    reloadDeliveries();
  }, [reload, reloadTimeline, reloadDeliveries]);
  useRealtimeEvent("alert.escalated", refreshAll);
  useRealtimeEvent("alert.acknowledged", refreshAll);
  useRealtimeEvent("alert.resolved", refreshAll);
  useRealtimeEvent("alert.updated", refreshAll);

  async function acknowledge() {
    setBusy("ack");
    try {
      await AlertApi.acknowledge(alertId);
      showToast("Thank you. The caregiver can see that you are responding.", "success");
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not acknowledge right now.", "error");
    } finally {
      setBusy(null);
      refreshAll();
    }
  }

  async function contactCaregiver(elderId: string) {
    setBusy("contact");
    try {
      const { data } = await ElderApi.contactCaregiver(elderId);
      showToast(data.notified ? "The caregiver has been sent an in-app message." : "No active caregiver is linked to this elder.", data.notified ? "success" : "error");
    } catch {
      showToast("Could not reach the caregiver right now.", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <AsyncView data={alert} isLoading={isLoading} error={error} onRetry={reload}>
        {(a) => {
          const closed = CLOSED.includes(a.status);
          return (
            <>
              <PageHeader
                back={{ href: "/contact", label: "Home" }}
                title={ALERT_TYPE_LABEL[a.type]}
                description={
                  <>
                    {a.elder?.user.name} · detected {dayTime(a.detectedAt)}
                  </>
                }
                actions={<SeverityBadge severity={a.severity} />}
              />
              <Card>
                <p className="text-caption font-semibold uppercase tracking-wide text-neutral-600">What is happening now</p>
                <p className="mt-1 text-body font-medium text-neutral-900" aria-live="polite">
                  {alertStage(a)}
                </p>
              </Card>

              {!closed && (
                <Card className="flex flex-col gap-3">
                  {a.trustedContactAcknowledgedAt ? (
                    <p className="text-body font-medium text-success">
                      {a.trustedContactAcknowledgedBy?.name ?? "A trusted contact"} acknowledged at {formatDateTime(a.trustedContactAcknowledgedAt)}.
                    </p>
                  ) : (
                    <Button size="lg" onClick={acknowledge} isLoading={busy === "ack"} className="self-start">
                      <CheckCheck className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
                      Acknowledge
                    </Button>
                  )}
                  <p className="flex items-start gap-2 text-secondary text-neutral-600">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    Acknowledging tells the caregiver you are responding. It does not mark the emergency as resolved — the alert stays open until the
                    caregiver closes it. If someone needs urgent medical help, call 112.
                  </p>
                  <Button variant="secondary" onClick={() => contactCaregiver(a.elderId)} isLoading={busy === "contact"} className="self-start">
                    <PhoneCall className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    Message the caregiver
                  </Button>
                </Card>
              )}

              <EscalationPanel alert={a} />
              <DeliveryList deliveries={deliveries ?? []} title="Your SMS notifications" />
              <AlertTimeline events={timeline} />
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}
