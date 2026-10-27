"use client";

import { useCallback, useState } from "react";
import { CheckCheck, CheckCircle2, Users, XCircle } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, EmergencyApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { SeverityBadge } from "@/components/ui/StatusIndicator";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { AlertTimeline, DeliveryList, EscalationPanel } from "@/components/domain/AlertEscalation";
import { formatDateTime } from "@/lib/utils";
import type { Alert, AlertDelivery, AlertTimelineEvent } from "@/types/api";

/** docs/13 §20-21, docs/14 §15 Alert Details with escalation visibility and required actions. */
export default function CaregiverAlertDetailsPage({ params }: { params: { alertId: string } }) {
  const { alertId } = params;
  const { data: alert, isLoading, error, reload } = useFetch<Alert>(() => AlertApi.get(alertId), [alertId]);
  const { data: timeline, reload: reloadTimeline } = useFetch<AlertTimelineEvent[]>(() => AlertApi.timeline(alertId), [alertId]);
  const { data: deliveries, reload: reloadDeliveries } = useFetch<AlertDelivery[]>(() => AlertApi.deliveries(alertId), [alertId]);
  const { showToast } = useToast();
  const [isResolveOpen, setIsResolveOpen] = useState(false);
  const [isFalsePositiveOpen, setIsFalsePositiveOpen] = useState(false);

  const refreshAll = useCallback(() => {
    reload();
    reloadTimeline();
    reloadDeliveries();
  }, [reload, reloadTimeline, reloadDeliveries]);
  const [busy, setBusy] = useState<"ack" | "escalate" | null>(null);

  useRealtimeEvent("alert.acknowledged", refreshAll);
  useRealtimeEvent("alert.escalated", refreshAll);
  useRealtimeEvent("alert.resolved", refreshAll);
  useRealtimeEvent("alert.updated", refreshAll);
  useRealtimeEvent("delivery.updated", refreshAll);

  async function handleAcknowledge() {
    setBusy("ack");
    try {
      await AlertApi.acknowledge(alertId);
      showToast("Acknowledged. The alert stays open until you resolve it.", "success");
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not acknowledge the alert.", "error");
    } finally {
      setBusy(null);
      refreshAll();
    }
  }

  async function handleEscalate(emergencyId: string) {
    setBusy("escalate");
    try {
      await EmergencyApi.escalate(emergencyId);
      showToast("Trusted contacts are being notified.", "success");
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not escalate.", "error");
    } finally {
      setBusy(null);
      refreshAll();
    }
  }

  const isClosed = Boolean(alert && ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(alert.status));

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
              <dl className="grid grid-cols-1 gap-3 text-secondary sm:grid-cols-3">
                <div>
                  <dt className="text-caption text-neutral-500">Elder</dt>
                  <dd className="font-medium text-neutral-900">{alertData.elder?.user.name ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-caption text-neutral-500">Status</dt>
                  <dd className="font-medium text-neutral-900">{alertData.status.replace(/_/g, " ")}</dd>
                </div>
                <div>
                  <dt className="text-caption text-neutral-500">Detected</dt>
                  <dd className="text-neutral-900">{formatDateTime(alertData.detectedAt)}</dd>
                </div>
              </dl>
            </Card>

            {!isClosed && (
              <div className="flex flex-wrap gap-3">
                {!alertData.acknowledgedAt && (
                  <Button variant="primary" onClick={handleAcknowledge} isLoading={busy === "ack"}>
                    <CheckCheck className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    Acknowledge — I am responding
                  </Button>
                )}
                {alertData.emergency && !alertData.trustedContactNotifiedAt && (
                  <Button variant="secondary" onClick={() => handleEscalate(alertData.emergency!.id)} isLoading={busy === "escalate"}>
                    <Users className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    Notify trusted contacts now
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setIsResolveOpen(true)}>
                  <CheckCircle2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Resolve
                </Button>
                <Button variant="destructive" onClick={() => setIsFalsePositiveOpen(true)}>
                  <XCircle className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Mark false positive
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              <div className="flex flex-col gap-5">
                <EscalationPanel alert={alertData} />
                <DeliveryList deliveries={deliveries ?? []} />
              </div>
              <AlertTimeline events={timeline} />
            </div>

            <ResolveModal alertId={alertId} isOpen={isResolveOpen} onClose={() => setIsResolveOpen(false)} onDone={refreshAll} />
            <FalsePositiveModal alertId={alertId} isOpen={isFalsePositiveOpen} onClose={() => setIsFalsePositiveOpen(false)} onDone={refreshAll} />
          </>
        )}
      </AsyncView>
    </div>
  );
}

function ResolveModal({ alertId, isOpen, onClose, onDone }: { alertId: string; isOpen: boolean; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const { showToast } = useToast();

  async function handleSubmit() {
    try {
      await AlertApi.resolve(alertId, note || undefined);
      showToast("Alert resolved.", "success");
      onDone();
      onClose();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not resolve alert.", "error");
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Resolve Alert"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit}>
            Resolve
          </Button>
        </>
      }
    >
      <Textarea label="Resolution note (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
    </Modal>
  );
}

function FalsePositiveModal({ alertId, isOpen, onClose, onDone }: { alertId: string; isOpen: boolean; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { showToast } = useToast();

  async function handleSubmit() {
    try {
      await AlertApi.falsePositive(alertId, reason || undefined);
      showToast("Marked as false positive.", "success");
      onDone();
      onClose();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not update alert.", "error");
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mark False Positive"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleSubmit}>
            Confirm
          </Button>
        </>
      }
    >
      <Textarea label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
    </Modal>
  );
}
