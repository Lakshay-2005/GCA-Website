"use client";

import { useCallback, useState } from "react";
import { CheckCircle2, Clock, PhoneCall } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { SeverityBadge } from "@/components/ui/StatusIndicator";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/lib/utils";
import type { Alert } from "@/types/api";

/** docs/13 §28 Trusted Contact Alert — read-only status; "[CONTACT CAREGIVER]" is the one permitted action. */
export default function ContactAlertDetailsPage({ params }: { params: { alertId: string } }) {
  const { alertId } = params;
  const { data: alert, isLoading, error, reload } = useFetch<Alert>(() => AlertApi.get(alertId), [alertId]);
  const { showToast } = useToast();
  const [isContacting, setIsContacting] = useState(false);
  useRealtimeEvent("alert.escalated", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.resolved", useCallback(() => reload(), [reload]));

  async function handleContactCaregiver(elderId: string) {
    setIsContacting(true);
    try {
      await ElderApi.contactCaregiver(elderId);
      showToast("The caregiver has been notified.", "success");
    } catch {
      showToast("Could not reach the caregiver right now.", "error");
    } finally {
      setIsContacting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <AsyncView data={alert} isLoading={isLoading} error={error} onRetry={reload}>
        {(alertData) => (
          <>
            <div className="flex items-center justify-between">
              <h1 className="text-page-heading text-neutral-900">{alertData.type.replace(/_/g, " ")}</h1>
              <SeverityBadge severity={alertData.severity} />
            </div>

            <Card>
              <div className="flex flex-col gap-2.5 text-secondary text-neutral-700">
                {alertData.elder && <p>Elder: <span className="font-medium text-neutral-900">{alertData.elder.user.name}</span></p>}
                <p>Detected: {formatDateTime(alertData.detectedAt)}</p>
                <p>Status: {alertData.status.replace(/_/g, " ")}</p>
                {alertData.acknowledgedAt ? (
                  <p className="flex items-center gap-1.5 font-medium text-success">
                    <CheckCircle2 className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    Caregiver acknowledged at {formatDateTime(alertData.acknowledgedAt)}
                  </p>
                ) : (
                  <p className="flex items-center gap-1.5 font-medium text-warning">
                    <Clock className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    Awaiting caregiver response
                  </p>
                )}
              </div>
            </Card>

            {!alertData.acknowledgedAt && (
              <Button variant="primary" onClick={() => handleContactCaregiver(alertData.elderId)} isLoading={isContacting} className="self-start">
                <PhoneCall className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Contact Caregiver
              </Button>
            )}

            <p className="flex items-start gap-2 text-secondary text-neutral-500">
              <PhoneCall className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              If this remains unacknowledged, you may be contacted directly.
            </p>
          </>
        )}
      </AsyncView>
    </div>
  );
}
