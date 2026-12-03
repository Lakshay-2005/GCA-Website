"use client";

import { useCallback, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MessageCircle, Phone, Siren, Watch } from "lucide-react";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { ElderApi, EmergencyApi, VoiceApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { useToast } from "@/components/ui/Toast";
import { Avatar } from "@/components/ui/Avatar";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { ElderEmergencyHero } from "@/components/domain/elder/ElderEmergencyHero";
import type { Alert, TrustedContactView } from "@/types/api";
import { Illustration } from "@/components/brand/Illustration";

/**
 * docs/13 §13 Elder Emergency. The web SOS action is the current software
 * emergency mechanism — distinct from the wearable's physical button, which
 * only mutes the local fall buzzer and does not trigger this workflow (docs/16 §9).
 * SOS is tap → confirm (no hold or swipe gestures, which older adults find hard).
 */
export default function ElderEmergencyPage() {
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  if (elderLoading || !elderId) return <CardSkeleton />;
  return <ElderEmergencyContent elderId={elderId} />;
}

function ElderEmergencyContent({ elderId }: { elderId: string }) {
  const { data: activeEmergency, reload } = useFetch<Alert | null>(() => EmergencyApi.getActive(elderId), [elderId]);
  const { data: contacts } = useFetch<TrustedContactView[]>(() => ElderApi.listTrustedContacts(elderId), [elderId]);
  const refresh = useCallback(() => reload(), [reload]);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.escalated", refresh);
  useRealtimeEvent("alert.resolved", refresh);
  const [isSending, setIsSending] = useState(false);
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
    try {
      await EmergencyApi.triggerSos(elderId);
      setConfirming(false);
      showToast("Help request sent. Your caregiver is being alerted.", "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not send your request. Please try again.", "error");
    } finally {
      setIsSending(false);
    }
  }

  const isActive = activeEmergency && !["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(activeEmergency.status);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex flex-col gap-6">
        <h1 className="text-elder-heading text-neutral-900 sm:text-elder-display">Get help</h1>

        {isActive ? (
          <div>
            <p className="sr-only">Your help request is active.</p>
            <ElderEmergencyHero alert={activeEmergency} onChanged={refresh} />
          </div>
        ) : (
          <motion.button
            onClick={() => setConfirming(true)}
            whileTap={{ scale: 0.97 }}
            className="group relative flex min-h-[240px] w-full flex-col items-center justify-center gap-4 overflow-hidden rounded-[40px] bg-emergency px-6 text-white hover:bg-emergency-hover shadow-raised focus-visible:ring-emergency sm:min-h-[300px]"
          >
            <span className="pulse-ring relative flex h-24 w-24 items-center justify-center rounded-full bg-white/20 sm:h-28 sm:w-28">
              <Siren className="h-12 w-12 sm:h-14 sm:w-14" strokeWidth={2} aria-hidden="true" />
            </span>
            <span className="relative font-display text-[36px] font-semibold leading-none sm:text-[44px]">Get help now</span>
            <span className="relative text-[18px] text-white/85">Tap once. We&apos;ll ask you to confirm.</span>
          </motion.button>
        )}

        <button
          onClick={handleContactCaregiver}
          className="pressable flex min-h-[68px] items-center justify-center gap-3 rounded-pill border border-neutral-300 bg-surface text-[20px] font-extrabold text-neutral-900 shadow-card hover:bg-neutral-100"
        >
          <MessageCircle className="h-6 w-6 text-primary" strokeWidth={2.25} aria-hidden="true" />
          Send my caregiver a message
        </button>
        <a
          href="tel:112"
          className="pressable flex min-h-[60px] items-center justify-center gap-3 rounded-pill bg-neutral-100 text-[18px] font-bold text-neutral-700 hover:bg-neutral-200"
        >
          <Phone className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" /> Medical emergency? Call 112
        </a>
      </div>

      <aside className="flex flex-col gap-6 lg:pt-[62px]">
        <section aria-labelledby="what-happens" className="rounded-container border border-neutral-200/70 bg-surface p-6 shadow-card">
          <div className="flex items-center justify-between gap-4">
            <h2 id="what-happens" className="text-[24px] font-semibold leading-tight text-neutral-900">
              What happens when you ask
            </h2>
            <span className="leaf-frame-sm flex h-20 w-24 shrink-0 items-center justify-center bg-warning-light" aria-hidden="true">
              <Illustration name="caring-hands" size={120} className="h-16 w-16" />
            </span>
          </div>
          <ol className="mt-4 flex flex-col gap-4">
            <Step n={1} title="Your caregiver is alerted" body="Right away, in the app (and by SMS when SMS is set up)." />
            <Step n={2} title="Then your family" body="If your caregiver doesn't respond within 1 minute." />
            <Step n={3} title="You can cancel" body="Tap “I'm OK” and everyone is told you're fine." />
          </ol>
          {contacts && contacts.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {contacts.map((c) => (
                <span key={c.id} className="flex items-center gap-2 rounded-full bg-neutral-100 py-1 pl-1 pr-3 text-[16px] font-semibold text-neutral-700">
                  <Avatar name={c.name} size="sm" /> {c.name}
                </span>
              ))}
            </div>
          )}
          <p className="mt-5 rounded-2xl bg-neutral-100 px-4 py-3 text-[15px] text-neutral-600">Sahaay does not call an ambulance or emergency services.</p>
        </section>
        <p className="flex items-start gap-3 px-2 text-[16px] text-neutral-500">
          <Watch className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          The button on your wearable only silences its beeping. It does not send a help request.
        </p>
      </aside>

      <AnimatePresence>
        {confirming && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-sm sm:items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !isSending && setConfirming(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="sos-confirm-title"
              initial={{ y: 60, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-[32px] bg-surface p-6 pb-[max(24px,env(safe-area-inset-bottom))] shadow-modal sm:p-8"
            >
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emergency-light text-emergency">
                <Siren className="h-8 w-8" strokeWidth={2.25} aria-hidden="true" />
              </span>
              <h2 id="sos-confirm-title" className="mt-4 text-center text-elder-heading text-neutral-900">
                Send a help request to your caregiver?
              </h2>
              <p className="mt-2 text-center text-[18px] text-neutral-600">They are alerted right away. Your family is alerted if they don&apos;t answer in 1 minute.</p>
              <div className="mt-6 flex flex-col gap-3">
                <button
                  onClick={handleSos}
                  disabled={isSending}
                  autoFocus
                  className="pressable min-h-[68px] rounded-[22px] bg-gradient-to-b from-red-500 to-red-600 text-[22px] font-bold text-white shadow-raised disabled:opacity-70"
                >
                  {isSending ? "Sending…" : "Yes, send it"}
                </button>
                <button
                  onClick={() => setConfirming(false)}
                  disabled={isSending}
                  className="pressable min-h-[64px] rounded-[22px] border border-neutral-200 text-[20px] font-bold text-neutral-700 hover:bg-neutral-100"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-light text-[16px] font-bold text-primary">{n}</span>
      <span>
        <span className="block text-[18px] font-bold text-neutral-900">{title}</span>
        <span className="block text-[16px] text-neutral-600">{body}</span>
      </span>
    </li>
  );
}
