"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { CheckCheck, CheckCircle2, ChevronRight, Eye, EyeOff, MessageCircle, Phone, Siren, UsersRound, X } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Avatar } from "@/components/ui/Avatar";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { ALERT_STATUS_LABEL, ALERT_TYPE_LABEL, alertStage, dayTime, isAlertOpen } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { Alert, TrustedContactDashboardEntry } from "@/types/api";

/**
 * Trusted-contact home: "Is everyone OK, and do I need to do anything?"
 * When an escalated emergency reaches this contact and they haven't responded,
 * it takes over the screen with the two actions that matter. Only consented
 * information is ever returned by the backend.
 */
export default function ContactDashboardPage() {
  const { user } = useAuth();
  const { data, isLoading, error, reload } = useFetch<TrustedContactDashboardEntry[]>(() => ElderApi.trustedContactDashboard(), []);
  const refresh = useCallback(() => reload(), [reload]);
  useRealtimeEvent("alert.created", refresh);
  useRealtimeEvent("alert.escalated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.resolved", refresh);
  const [dismissed, setDismissed] = useState<string[]>([]);

  const takeover = (data ?? [])
    .flatMap((e) => e.majorAlerts.filter((a) => isAlertOpen(a) && a.trustedContactNotifiedAt && !a.trustedContactAcknowledgedAt).map((a) => ({ alert: a, elderName: e.elder.name })))
    .find((t) => !dismissed.includes(t.alert.id));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header>
        <p className="text-[17px] font-medium text-neutral-500">Hello, {user?.name?.split(" ")[0] ?? ""}</p>
        <h1 className="text-elder-heading text-neutral-900 sm:text-elder-display">The people you look out for</h1>
      </header>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        loadingFallback={<CardSkeleton />}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No one has added you as a trusted contact yet"
        emptyDescription="A caregiver or elder can add you using your account email."
        emptyIcon={UsersRound}
      >
        {(entries) => (
          <div className={cn("grid gap-6", entries.length > 1 && "lg:grid-cols-2")}>
            {entries.map((entry, i) => (
              <motion.div key={entry.elder.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}>
                <PersonCard entry={entry} onChanged={refresh} />
              </motion.div>
            ))}
          </div>
        )}
      </AsyncView>

      <AnimatePresence>
        {takeover && <Takeover key={takeover.alert.id} alert={takeover.alert} elderName={takeover.elderName} onDone={refresh} onDismiss={() => setDismissed((d) => [...d, takeover.alert.id])} />}
      </AnimatePresence>
    </div>
  );
}

function PersonCard({ entry, onChanged }: { entry: TrustedContactDashboardEntry; onChanged: () => void }) {
  const open = entry.majorAlerts.filter(isAlertOpen);
  const past = entry.majorAlerts.filter((a) => !isAlertOpen(a));
  const first = entry.elder.name.split(" ")[0];

  return (
    <section aria-labelledby={`elder-${entry.elder.id}`} className="overflow-hidden rounded-[28px] border border-neutral-200/70 bg-surface shadow-card">
      <div className="flex items-center gap-4 p-6">
        <Avatar name={entry.elder.name} size="xl" />
        <div className="min-w-0">
          <h2 id={`elder-${entry.elder.id}`} className="text-[26px] font-bold leading-tight text-neutral-900">
            {entry.elder.name}
          </h2>
          <p className="text-[17px] text-neutral-500">
            {entry.relationshipLabel ? `You're listed as their ${entry.relationshipLabel.toLowerCase()}` : "You're a trusted contact"}
            {entry.isPrimaryEmergencyContact && " · primary"}
          </p>
        </div>
      </div>

      <div className="px-6 pb-6">
        {open.length > 0 ? (
          <div className="flex flex-col gap-3">
            {open.map((a) => (
              <OpenAlert key={a.id} alert={a} onChanged={onChanged} />
            ))}
          </div>
        ) : (
          <div className="flex items-start gap-4 rounded-[22px] bg-gradient-to-br from-emerald-50 to-teal-50 p-5 dark:from-emerald-500/10 dark:to-teal-500/5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-success text-white shadow-inset-hi">
              <CheckCircle2 className="h-6 w-6" strokeWidth={2.25} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[20px] font-bold text-neutral-900">Nothing needs you</p>
              <p className="text-[16px] text-neutral-600">No open emergency for {first}. This shows alerts only — not how {first} is feeling.</p>
            </div>
          </div>
        )}

        <p className="mt-4 flex items-center gap-2 text-[15px] text-neutral-500">
          {entry.vitalsConsent ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
          {entry.vitalsConsent ? `${first} shares heart-rate data with you.` : `${first} hasn't shared heart-rate data with you.`}
        </p>
      </div>

      {past.length > 0 && (
        <div className="border-t border-neutral-200/70">
          <h3 className="px-6 pb-1 pt-4 text-[13px] font-bold uppercase tracking-wider text-neutral-500">Earlier</h3>
          <ul>
            {past.slice(0, 4).map((a) => (
              <li key={a.id}>
                <Link href={`/contact/alerts/${a.id}`} className="flex min-h-touch items-center justify-between gap-3 px-6 py-3 hover:bg-neutral-100/70">
                  <span className="text-[16px] text-neutral-800">
                    {ALERT_TYPE_LABEL[a.type]} · {dayTime(a.detectedAt)}
                    <span className="text-neutral-500"> · {ALERT_STATUS_LABEL[a.status]}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-neutral-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function OpenAlert({ alert, onChanged }: { alert: Alert; onChanged: () => void }) {
  return (
    <div className="rounded-[22px] bg-gradient-to-br from-red-600 to-rose-700 p-5 text-white shadow-raised">
      <div className="flex items-start gap-3">
        <span className="pulse-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/20">
          <Siren className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[21px] font-bold">{ALERT_TYPE_LABEL[alert.type]}</p>
          <p className="text-[15px] text-white/80">Detected {dayTime(alert.detectedAt)}</p>
          <p className="mt-2 text-[16px] font-medium" aria-live="polite">
            {alertStage(alert)}
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {!alert.trustedContactAcknowledgedAt && <AckButton alert={alert} onChanged={onChanged} />}
        <Link href={`/contact/alerts/${alert.id}`} className="pressable flex min-h-[56px] items-center justify-center gap-2 rounded-2xl bg-black/20 text-[17px] font-bold hover:bg-black/30">
          View details <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

function AckButton({ alert, onChanged, big = false }: { alert: Alert; onChanged: () => void; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  async function ack() {
    setBusy(true);
    try {
      await AlertApi.acknowledge(alert.id);
      showToast("Thank you. The caregiver can see that you're responding.", "success");
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not acknowledge right now.", "error");
    } finally {
      setBusy(false);
      onChanged();
    }
  }
  return (
    <button
      onClick={ack}
      disabled={busy}
      className={cn("pressable flex items-center justify-center gap-2 rounded-2xl bg-white font-bold text-red-700 shadow-xs disabled:opacity-70", big ? "min-h-[68px] text-[21px]" : "min-h-[56px] text-[17px]")}
    >
      <CheckCheck className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
      {busy ? "Sending…" : "I'm on it"}
    </button>
  );
}

/** Full-screen takeover for an escalated emergency this contact hasn't answered yet. */
function Takeover({ alert, elderName, onDone, onDismiss }: { alert: Alert; elderName: string; onDone: () => void; onDismiss: () => void }) {
  const [messaging, setMessaging] = useState(false);
  const { showToast } = useToast();
  async function messageCaregiver() {
    setMessaging(true);
    try {
      const { data } = await ElderApi.contactCaregiver(alert.elderId);
      showToast(data.notified ? "The caregiver has been sent an in-app message." : "No active caregiver is linked.", data.notified ? "success" : "error");
    } catch {
      showToast("Could not reach the caregiver right now.", "error");
    } finally {
      setMessaging(false);
    }
  }
  const first = elderName.split(" ")[0];
  const what = alert.type === "FALL" ? `${first} may have fallen` : alert.type === "SOS" ? `${first} asked for help` : `${ALERT_TYPE_LABEL[alert.type]} — ${first}`;

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center bg-red-950/60 p-3 backdrop-blur-md sm:items-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="takeover-title"
        initial={{ y: 80, scale: 0.97, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={{ y: 60, opacity: 0 }}
        transition={{ type: "spring", stiffness: 340, damping: 32 }}
        className="relative w-full max-w-lg overflow-hidden rounded-[32px] bg-gradient-to-b from-red-600 to-rose-800 p-7 pb-[max(28px,env(safe-area-inset-bottom))] text-white shadow-modal"
      >
        <button onClick={onDismiss} aria-label="Not now" className="pressable absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-black/20 hover:bg-black/30">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        <span className="pulse-ring flex h-20 w-20 items-center justify-center rounded-full bg-white/20">
          <Siren className="h-10 w-10" strokeWidth={2} aria-hidden="true" />
        </span>
        <h2 id="takeover-title" className="mt-5 text-[32px] font-bold leading-tight">
          {what}
        </h2>
        <p className="mt-2 text-[18px] text-white/85">
          {dayTime(alert.detectedAt)} · the caregiver hasn&apos;t responded, so you&apos;re being asked to help.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <AckButton alert={alert} onChanged={onDone} big />
          <button onClick={messageCaregiver} disabled={messaging} className="pressable flex min-h-[60px] items-center justify-center gap-2 rounded-2xl bg-black/20 text-[18px] font-bold hover:bg-black/30">
            <MessageCircle className="h-5 w-5" aria-hidden="true" /> {messaging ? "Sending…" : "Message the caregiver"}
          </button>
          <a href="tel:112" className="pressable flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border border-white/30 text-[17px] font-bold hover:bg-white/10">
            <Phone className="h-5 w-5" aria-hidden="true" /> Medical emergency? Call 112
          </a>
        </div>
        <p className="mt-4 text-center text-[14px] text-white/70">“I&apos;m on it” tells everyone you&apos;re responding. Only the caregiver can close the alert.</p>
      </motion.div>
    </motion.div>
  );
}
