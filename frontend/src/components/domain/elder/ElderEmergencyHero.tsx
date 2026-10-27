"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HeartHandshake, Phone, Siren } from "lucide-react";
import { AlertApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { ALERT_TYPE_LABEL, dayTime } from "@/lib/labels";
import { useToast } from "@/components/ui/Toast";
import { useCountdown } from "@/hooks/useCountdown";
import type { Alert } from "@/types/api";

function elderStage(a: Alert): string {
  if (a.acknowledgedAt) return "Your caregiver has seen it and is responding.";
  if (a.trustedContactAcknowledgedAt) return "Your family has seen it and is responding.";
  if (a.trustedContactNotifiedAt) return "Your caregiver hasn't answered yet, so your family is being alerted too.";
  if (a.caregiverNotifiedAt) return "Your caregiver has been alerted.";
  return "Getting help ready…";
}

/**
 * The elder's emergency view: what happened, who has been told, a live countdown
 * to the next escalation step, and "I'm OK" (two taps) for falls and SOS.
 */
export function ElderEmergencyHero({ alert, onChanged }: { alert: Alert; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const cancellable = alert.type === "FALL" || alert.type === "SOS";
  const waiting = !alert.acknowledgedAt && !alert.trustedContactAcknowledgedAt;
  const countdown = useCountdown(waiting && !alert.trustedContactNotifiedAt ? alert.ackDeadlineAt : null);

  async function imOk() {
    setBusy(true);
    try {
      await AlertApi.cancel(alert.id);
      showToast("Alert cancelled. Everyone has been told you're OK.", "success");
      onChanged();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not cancel. Please try again.", "error");
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <motion.section
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 300, damping: 28 }}
      aria-live="assertive"
      className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-red-600 to-rose-700 p-6 text-white shadow-raised sm:p-8"
    >
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
      <div className="relative flex items-start gap-4">
        <span className="pulse-ring flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/20">
          <Siren className="h-7 w-7" strokeWidth={2.25} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-bold uppercase tracking-wider text-white/80">{ALERT_TYPE_LABEL[alert.type]}</p>
          <h2 className="mt-0.5 text-elder-heading font-bold">{elderStage(alert)}</h2>
          <p className="mt-1 text-[18px] text-white/85">Started {dayTime(alert.detectedAt)}</p>
        </div>
      </div>

      {countdown && (
        <p className="relative mt-5 rounded-2xl bg-black/15 px-4 py-3 text-[18px] font-semibold">
          Your family will be alerted in <span className="tabular font-bold">{countdown}</span> if your caregiver doesn&apos;t answer.
        </p>
      )}

      <div className="relative mt-5 flex flex-col gap-3">
        <AnimatePresence mode="wait" initial={false}>
          {cancellable && confirming ? (
            <motion.div key="confirm" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="flex flex-col gap-3 rounded-2xl bg-white p-4 text-neutral-900">
              <p className="text-elder-body font-bold text-[#181715]">Cancel the alert? Everyone will be told you&apos;re OK.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button onClick={imOk} disabled={busy} className="pressable min-h-[60px] rounded-2xl bg-[#15803d] text-[20px] font-bold text-white disabled:opacity-60">
                  {busy ? "Cancelling…" : "Yes, I'm OK"}
                </button>
                <button onClick={() => setConfirming(false)} disabled={busy} className="pressable min-h-[60px] rounded-2xl border-2 border-red-600 text-[20px] font-bold text-red-700">
                  Keep help coming
                </button>
              </div>
            </motion.div>
          ) : cancellable ? (
            <motion.div key="ok" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
              <button onClick={() => setConfirming(true)} className="pressable flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-white text-[21px] font-bold text-red-700 shadow-xs">
                <HeartHandshake className="h-6 w-6" strokeWidth={2.25} aria-hidden="true" />
                {alert.type === "FALL" ? "I'm OK — I didn't fall" : "I'm OK — cancel help"}
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <a href="tel:112" className="pressable flex min-h-[56px] items-center justify-center gap-2 rounded-2xl bg-black/20 text-[18px] font-bold text-white hover:bg-black/30">
          <Phone className="h-5 w-5" aria-hidden="true" /> Need an ambulance? Call 112
        </a>
      </div>
    </motion.section>
  );
}
