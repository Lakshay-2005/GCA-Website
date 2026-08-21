"use client";

import { useCallback, useState } from "react";
import { CheckCheck, CheckCircle2, Circle, History, ShieldCheck, XCircle } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { SeverityBadge } from "@/components/ui/StatusIndicator";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/lib/utils";
import type { Alert, AlertTimelineEvent, EscalationTier } from "@/types/api";

const TIERS: { tier: EscalationTier; label: string }[] = [
  { tier: "TIER_1_SOURCE", label: "Event Detected" },
  { tier: "TIER_2_CAREGIVER", label: "Caregiver" },
  { tier: "TIER_3_TRUSTED_CONTACT", label: "Trusted Contact" },
  { tier: "TIER_4_EMERGENCY_SERVICES", label: "Emergency Services" },
];
const TIER_ORDER: EscalationTier[] = TIERS.map((t) => t.tier);

/** docs/13 §20-21, docs/14 §15 Alert Details with escalation visibility and required actions. */
export default function CaregiverAlertDetailsPage({ params }: { params: { alertId: string } }) {
  const { alertId } = params;
  const { data: alert, isLoading, error, reload } = useFetch<Alert>(() => AlertApi.get(alertId), [alertId]);
  const { data: timeline, reload: reloadTimeline } = useFetch<AlertTimelineEvent[]>(() => AlertApi.timeline(alertId), [alertId]);
  const { showToast } = useToast();
  const [isResolveOpen, setIsResolveOpen] = useState(false);
  const [isFalsePositiveOpen, setIsFalsePositiveOpen] = useState(false);

  const refreshAll = useCallback(() => {
    reload();
    reloadTimeline();
  }, [reload, reloadTimeline]);

  useRealtimeEvent("alert.acknowledged", refreshAll);
  useRealtimeEvent("alert.escalated", refreshAll);
  useRealtimeEvent("alert.resolved", refreshAll);
  useRealtimeEvent("alert.updated", refreshAll);

  async function handleAcknowledge() {
    try {
      await AlertApi.acknowledge(alertId);
      showToast("Alert acknowledged.", "success");
      refreshAll();
    } catch {
      showToast("Could not acknowledge alert.", "error");
    }
  }

  const isClosed = alert && ["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(alert.status);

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
              <div className="grid grid-cols-2 gap-3 text-secondary text-neutral-700">
                <p>
                  Status: <span className="font-medium text-neutral-900">{alertData.status.replace(/_/g, " ")}</span>
                </p>
                <p>Detected: {formatDateTime(alertData.detectedAt)}</p>
                {alertData.acknowledgedAt && <p>Acknowledged: {formatDateTime(alertData.acknowledgedAt)}</p>}
                {alertData.resolvedAt && <p>Resolved: {formatDateTime(alertData.resolvedAt)}</p>}
              </div>
            </Card>

            {alertData.severity === "EMERGENCY" && (
              <Card>
                <CardHeader title="Escalation Status" icon={ShieldCheck} />
                <div className="flex flex-col gap-2.5">
                  {TIERS.map((tierInfo, idx) => {
                    const currentIdx = TIER_ORDER.indexOf(alertData.currentEscalationTier);
                    const reached = idx <= currentIdx;
                    const StepIcon = reached ? CheckCircle2 : Circle;
                    return (
                      <div key={tierInfo.tier} className="flex items-center gap-2.5 text-secondary">
                        <StepIcon className={reached ? "h-4 w-4 text-success" : "h-4 w-4 text-neutral-300"} strokeWidth={2} aria-hidden="true" />
                        <span className={reached ? "font-medium text-neutral-900" : "text-neutral-400"}>{tierInfo.label}</span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}

            {!isClosed && (
              <div className="flex flex-wrap gap-3">
                {alertData.status !== "ACKNOWLEDGED" && (
                  <Button variant="primary" onClick={handleAcknowledge}>
                    <CheckCheck className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    I Have Got This
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setIsResolveOpen(true)}>
                  <CheckCircle2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Resolve
                </Button>
                <Button variant="destructive" onClick={() => setIsFalsePositiveOpen(true)}>
                  <XCircle className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Mark False Positive
                </Button>
              </div>
            )}

            <Card>
              <CardHeader title="Timeline" icon={History} />
              <div className="flex flex-col gap-3">
                {timeline?.map((event) => (
                  <div key={event.id} className="border-l-2 border-neutral-200 pl-3">
                    <p className="text-caption text-neutral-400">{formatDateTime(event.createdAt)}</p>
                    <p className="text-body text-neutral-800">{event.message}</p>
                  </div>
                ))}
              </div>
            </Card>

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
    } catch {
      showToast("Could not resolve alert.", "error");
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
    } catch {
      showToast("Could not update alert.", "error");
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
