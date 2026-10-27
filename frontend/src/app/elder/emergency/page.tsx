"use client";

import { useState } from "react";
import { PhoneCall, Siren } from "lucide-react";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { EmergencyApi, VoiceApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { formatDateTime } from "@/lib/utils";
import type { Alert } from "@/types/api";

/**
 * docs/13 §13 Elder Emergency. The web SOS action is the current software
 * emergency mechanism — distinct from the wearable's physical button, which
 * only mutes the local fall buzzer and does not trigger this workflow (docs/16 §9).
 */
export default function ElderEmergencyPage() {
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  if (elderLoading || !elderId) return <p className="text-elder-body text-neutral-500">Loading…</p>;
  return <ElderEmergencyContent elderId={elderId} />;
}

function ElderEmergencyContent({ elderId }: { elderId: string }) {
  const { data: activeEmergency, reload } = useFetch<Alert | null>(() => EmergencyApi.getActive(elderId), [elderId]);
  useRealtimeEvent("alert.updated", reload);
  useRealtimeEvent("alert.acknowledged", reload);
  useRealtimeEvent("alert.escalated", reload);
  useRealtimeEvent("alert.resolved", reload);
  const [isSending, setIsSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { showToast } = useToast();

  async function handleContactCaregiver() {
    try {
      await VoiceApi.process({ text: "contact my caregiver", language: "EN", elderId });
      showToast("Your caregiver has been sent a message in the app.", "success");
    } catch {
      showToast("Could not reach your caregiver right now.", "error");
    }
  }

  async function handleSos() {
    setIsSending(true);
    setFeedback(null);
    try {
      await EmergencyApi.triggerSos(elderId);
      setFeedback("Your help request was sent. Your caregiver is being alerted.");
      setConfirming(false);
      reload();
    } catch (err) {
      setFeedback(err instanceof ApiClientError ? err.message : "Could not send your request. Please try again.");
    } finally {
      setIsSending(false);
    }
  }

  const isActive = activeEmergency && !["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(activeEmergency.status);

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5">
      <h1 className="text-elder-heading text-neutral-900">Get help</h1>

      {isActive ? (
        <Card className="flex flex-col gap-3 border-emergency/30 bg-emergency-light">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-pill bg-emergency text-white">
              <Siren className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-elder-body font-bold text-neutral-900">Your help request is active</p>
              <p className="text-body text-neutral-700">Since {formatDateTime(activeEmergency.detectedAt)}</p>
            </div>
          </div>
          <p className="text-elder-body text-neutral-900" role="status" aria-live="polite">
            {activeEmergency.acknowledgedAt
              ? "Your caregiver has seen it and is responding."
              : activeEmergency.trustedContactAcknowledgedAt
                ? "A trusted contact has seen it and is responding."
                : activeEmergency.trustedContactNotifiedAt
                  ? "Your caregiver has not answered yet, so your trusted contacts are being alerted."
                  : "Your caregiver is being alerted. Waiting for them to respond."}
          </p>
          <p className="text-body font-semibold text-neutral-900">If you need urgent medical help, call 112.</p>
        </Card>
      ) : confirming ? (
        <Card className="flex flex-col gap-4 border-emergency/30">
          <p className="text-elder-body font-semibold text-neutral-900">Send a help request to your caregiver?</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button variant="emergency" size="elder" onClick={handleSos} isLoading={isSending}>
              <Siren className="h-5 w-5" aria-hidden="true" />
              Yes, send it
            </Button>
            <Button variant="secondary" size="elder" onClick={() => setConfirming(false)} disabled={isSending}>
              Cancel
            </Button>
          </div>
        </Card>
      ) : (
        <button
          onClick={() => setConfirming(true)}
          className="flex min-h-[120px] w-full flex-col items-center justify-center gap-2 rounded-container bg-emergency px-6 text-white shadow-raised transition-transform active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-emergency focus-visible:ring-offset-2"
        >
          <Siren className="h-10 w-10" strokeWidth={2} aria-hidden="true" />
          <span className="text-elder-heading font-bold">Get help now</span>
        </button>
      )}

      {feedback && (
        <Card role="status" aria-live="polite">
          <p className="text-elder-body text-neutral-800">{feedback}</p>
        </Card>
      )}

      <Card>
        <h2 className="text-card-heading text-neutral-900">What happens when you ask for help</h2>
        <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-body text-neutral-700">
          <li>Your caregiver is alerted in the app (and by SMS when SMS is set up).</li>
          <li>If they do not respond within 1 minute, your trusted contacts are alerted.</li>
          <li>GCA does not call an ambulance or emergency services.</li>
        </ol>
        <p className="mt-3 text-secondary text-neutral-600">
          The button on your wearable only silences its beeping; it does not send a help request.
        </p>
      </Card>

      <Button variant="secondary" size="elder" fullWidth onClick={handleContactCaregiver}>
        <PhoneCall className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        Send my caregiver a message
      </Button>
    </div>
  );
}
