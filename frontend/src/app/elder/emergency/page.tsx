"use client";

import { useState } from "react";
import { CheckCircle2, PhoneCall, Siren } from "lucide-react";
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
  const { showToast } = useToast();

  async function handleContactCaregiver() {
    try {
      await VoiceApi.process({ text: "contact my caregiver", language: "EN", elderId });
      showToast("A message was sent to your caregiver in the app.", "success");
    } catch {
      showToast("Could not reach your caregiver right now.", "error");
    }
  }

  async function handleSos() {
    setIsSending(true);
    setFeedback(null);
    try {
      await EmergencyApi.triggerSos(elderId);
      setFeedback("Your caregiver is being alerted. If you need urgent medical help, call 112.");
      reload();
    } catch (err) {
      setFeedback(err instanceof ApiClientError ? err.message : "Could not send your request. Please try again.");
    } finally {
      setIsSending(false);
    }
  }

  const isActive = activeEmergency && !["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(activeEmergency.status);

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-6 text-center">
      <h1 className="text-elder-heading text-neutral-900">Emergency</h1>

      {isActive ? (
        <Card className="flex w-full flex-col items-center gap-2 border-emergency/30 bg-emergency-light py-8">
          <CheckCircle2 className="h-10 w-10 text-emergency" strokeWidth={2} aria-hidden="true" />
          <p className="text-card-heading text-emergency">Emergency alert is active</p>
          <p className="text-secondary text-neutral-700" aria-live="polite">
            {activeEmergency.acknowledgedAt
              ? "Your caregiver has acknowledged and is responding."
              : activeEmergency.trustedContactNotifiedAt
                ? "Your caregiver has not answered yet, so your trusted contacts are being alerted."
                : "Your caregiver is being alerted. Waiting for them to respond."}
          </p>
          <p className="text-caption text-neutral-500">Since {formatDateTime(activeEmergency.detectedAt)}</p>
          <p className="mt-2 text-secondary font-semibold text-neutral-800">If you need urgent medical help, call 112.</p>
        </Card>
      ) : (
        <div className="relative flex h-52 w-52 items-center justify-center">
          <span className="absolute inset-0 rounded-pill bg-emergency/15" aria-hidden="true" />
          <button
            onClick={handleSos}
            disabled={isSending}
            aria-label="Send emergency alert to my caregiver"
            className="relative flex h-44 w-44 flex-col items-center justify-center gap-2 rounded-pill bg-emergency text-white shadow-modal transition-transform active:scale-95 disabled:opacity-60"
          >
            <Siren className="h-10 w-10" strokeWidth={2} aria-hidden="true" />
            <span className="text-elder-body font-bold tracking-wide">{isSending ? "Sending…" : "SEND SOS"}</span>
          </button>
        </div>
      )}

      {feedback && (
        <Card className="w-full">
          <p className="text-elder-body text-neutral-800">{feedback}</p>
        </Card>
      )}

      <p className="text-secondary text-neutral-500">
        This button alerts your caregiver through the GCA app. It is separate from the button on your wearable device, which only silences the beeping sound.
      </p>

      <Button variant="secondary" size="elder" fullWidth onClick={handleContactCaregiver}>
        <PhoneCall className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        Contact My Caregiver
      </Button>
    </div>
  );
}
