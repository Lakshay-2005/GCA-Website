"use client";

import { useCallback } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { CheckCircle2, ChevronRight, HelpCircle, Mic, Pill, ShieldAlert, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { useDoseActions } from "@/hooks/useDoseActions";
import { ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Avatar } from "@/components/ui/Avatar";
import { Skeleton } from "@/components/ui/Skeleton";
import { VitalTiles } from "@/components/domain/VitalTiles";
import { DoseActionsBar, DoseList, canConfirmDose, type DoseRow } from "@/components/domain/DoseList";
import { ElderEmergencyHero } from "@/components/domain/elder/ElderEmergencyHero";
import { computeElderStatus, type ElderStatusTone } from "@/lib/elderStatus";
import { dayTime, isToday } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { ElderDashboard, TrustedContactView } from "@/types/api";

const STATUS_TONE: Record<ElderStatusTone, { card: string; chip: string; icon: LucideIcon }> = {
  emergency: { card: "from-red-50 to-rose-50 dark:from-red-500/10 dark:to-rose-500/5 border-red-200/70 dark:border-red-400/20", chip: "bg-emergency text-white", icon: ShieldAlert },
  attention: { card: "from-amber-50 to-orange-50 dark:from-amber-500/10 dark:to-orange-500/5 border-amber-200/70 dark:border-amber-400/20", chip: "bg-warning text-white", icon: TriangleAlert },
  unknown: { card: "from-neutral-100 to-neutral-50 border-neutral-200", chip: "bg-neutral-500 text-white", icon: HelpCircle },
  ok: { card: "from-emerald-50 to-teal-50 dark:from-emerald-500/10 dark:to-teal-500/5 border-emerald-200/70 dark:border-emerald-400/20", chip: "bg-success text-white", icon: CheckCircle2 },
};

function greetingForNow(): string {
  const hour = new Date().getHours(); // device-local time, used only for a greeting
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

const rise = (i: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, delay: 0.05 * i, ease: [0.22, 1, 0.36, 1] as const },
});

/**
 * Elder "Today". One question per zone: am I OK (status), what do I do now
 * (next dose), how do I get help and who will come (help rail). Laptop uses the
 * full width in two columns; phones stack in priority order.
 */
export default function ElderHomePage() {
  const { user } = useAuth();
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  const firstName = user?.name?.split(" ")[0] ?? "there";
  if (elderLoading || !elderId) return <TodaySkeleton />;
  return <ElderHomeContent elderId={elderId} firstName={firstName} />;
}

function ElderHomeContent({ elderId, firstName }: { elderId: string; firstName: string }) {
  const { data, isLoading, error, reload } = useFetch<ElderDashboard>(() => ElderApi.elderDashboard(elderId), [elderId]);
  const { data: contacts } = useFetch<TrustedContactView[]>(() => ElderApi.listTrustedContacts(elderId), [elderId]);
  const refresh = useCallback(() => reload(), [reload]);
  useRealtimeEvent("telemetry.updated", refresh);
  useRealtimeEvent("alert.created", refresh);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.escalated", refresh);
  useRealtimeEvent("alert.resolved", refresh);
  useRealtimeEvent("device.updated", refresh);
  useRealtimeEvent("medication.updated", refresh);
  const actions = useDoseActions(refresh);
  const today = new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="flex flex-col gap-6">
      <motion.header {...rise(0)} className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[17px] font-medium text-neutral-500">{today}</p>
          <h1 className="text-elder-heading text-neutral-900 sm:text-elder-display">
            {greetingForNow()}, {firstName}
          </h1>
        </div>
        <Link
          href="/elder/voice"
          aria-label="Talk to GCA"
          className="pressable flex h-14 shrink-0 items-center gap-2 rounded-full border border-neutral-200 bg-surface px-4 text-[17px] font-bold text-neutral-800 shadow-xs hover:bg-neutral-100 sm:px-5"
        >
          <Mic className="h-6 w-6 text-primary" strokeWidth={2.25} aria-hidden="true" />
          <span className="hidden sm:inline">Talk</span>
        </Link>
      </motion.header>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload} loadingFallback={<TodaySkeleton bare />}>
        {(dashboard) => {
          const emergencies = dashboard.activeAlerts.filter((a) => a.severity === "EMERGENCY");
          const status = computeElderStatus(dashboard);
          const tone = STATUS_TONE[status.tone];
          const todays = (dashboard.upcomingMedications as DoseRow[]).filter((d) => isToday(d.scheduledFor));
          const done = todays.filter((d) => d.status === "TAKEN" || d.status === "DELAYED").length;
          const next = [...todays].sort((a, b) => +new Date(a.scheduledFor) - +new Date(b.scheduledFor)).find((d) => canConfirmDose(d));
          const later = todays.find((d) => d.status === "UPCOMING" && !canConfirmDose(d));

          return (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px]">
              <div className="flex min-w-0 flex-col gap-6">
                {emergencies.map((alert, i) => (
                  <motion.div key={alert.id} {...rise(1 + i)}>
                    <ElderEmergencyHero alert={alert} onChanged={refresh} />
                  </motion.div>
                ))}

                {status.tone !== "emergency" && (
                  <motion.section
                    {...rise(1)}
                    role="status"
                    aria-live="polite"
                    className={cn("flex items-center gap-5 rounded-[28px] border bg-gradient-to-br p-6 sm:p-7", tone.card)}
                  >
                    <span className={cn("flex h-16 w-16 shrink-0 items-center justify-center rounded-full shadow-inset-hi sm:h-[72px] sm:w-[72px]", tone.chip)}>
                      <tone.icon className="h-8 w-8 sm:h-9 sm:w-9" strokeWidth={2.25} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-elder-heading text-neutral-900">{status.title}</p>
                      <p className="mt-0.5 text-[18px] text-neutral-600">{status.detail}</p>
                    </div>
                  </motion.section>
                )}

                <motion.section {...rise(2)} aria-labelledby="next-heading" className="rounded-[28px] border border-neutral-200/70 bg-surface p-6 shadow-card sm:p-7">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h2 id="next-heading" className="flex items-center gap-2.5 text-[15px] font-bold uppercase tracking-wider text-neutral-500">
                      <Pill className="h-5 w-5 text-primary" strokeWidth={2.25} aria-hidden="true" /> {next ? "Now" : "Next up"}
                    </h2>
                    {todays.length > 0 && <ProgressDots total={todays.length} done={done} />}
                  </div>
                  {next ? (
                    <div className="flex flex-col gap-5">
                      <div>
                        <p className="text-elder-heading text-neutral-900">
                          {next.medicationName} <span className="font-normal text-neutral-500">· {next.dosage}</span>
                        </p>
                        <p className="text-[18px] text-neutral-500">
                          {next.status === "MISSED" ? "Was due" : "Due"} {dayTime(next.scheduledFor)}
                        </p>
                      </div>
                      <DoseActionsBar dose={next} large {...actions} />
                    </div>
                  ) : later ? (
                    <p className="text-elder-body text-neutral-700">
                      <span className="font-bold text-neutral-900">{later.medicationName}</span> at {dayTime(later.scheduledFor).replace(/^Today /, "")}. Nothing to take right now.
                    </p>
                  ) : todays.length ? (
                    <p className="flex items-center gap-2 text-elder-body font-semibold text-success">
                      <CheckCircle2 className="h-6 w-6" aria-hidden="true" /> All of today&apos;s medicine is done.
                    </p>
                  ) : (
                    <p className="text-elder-body text-neutral-600">No medicine is scheduled for today.</p>
                  )}
                </motion.section>

                {todays.length > 1 && (
                  <motion.section {...rise(3)} aria-labelledby="today-heading" className="rounded-[28px] border border-neutral-200/70 bg-surface p-6 shadow-card sm:p-7">
                    <div className="mb-1 flex items-center justify-between">
                      <h2 id="today-heading" className="text-[22px] font-bold text-neutral-900">
                        Today&apos;s medicine
                      </h2>
                      <Link href="/elder/medications" className="pressable flex min-h-touch items-center gap-1 rounded-full px-3 text-[17px] font-bold text-primary hover:bg-primary-light">
                        All <ChevronRight className="h-5 w-5" aria-hidden="true" />
                      </Link>
                    </div>
                    <DoseList doses={todays} large showMedication />
                  </motion.section>
                )}
              </div>

              <aside className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-8 lg:self-start" aria-label="Help and readings">
                <motion.section {...rise(2)} aria-labelledby="help-heading" className="rounded-[28px] border border-neutral-200/70 bg-surface p-6 shadow-card">
                  <h2 id="help-heading" className="text-[22px] font-bold text-neutral-900">
                    Need help?
                  </h2>
                  <Link
                    href="/elder/emergency"
                    className="pressable mt-4 flex min-h-[76px] items-center justify-center gap-3 rounded-[22px] bg-gradient-to-b from-red-500 to-red-600 px-5 text-[24px] font-bold text-white shadow-raised shadow-inset-hi hover:from-red-600 hover:to-red-700 focus-visible:ring-emergency"
                  >
                    <ShieldAlert className="h-7 w-7" strokeWidth={2.25} aria-hidden="true" />
                    Get help now
                  </Link>
                  <div className="mt-5">
                    <p className="flex items-center gap-2 text-[15px] font-bold uppercase tracking-wider text-neutral-500">
                      <Users className="h-4 w-4" aria-hidden="true" /> Who gets told
                    </p>
                    <ol className="mt-3 flex flex-col gap-3">
                      <li className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-light text-[16px] font-bold text-primary">1</span>
                        <span className="text-[17px] leading-snug text-neutral-700">
                          <span className="font-bold text-neutral-900">Your caregiver</span>, right away
                        </span>
                      </li>
                      {(contacts ?? []).slice(0, 3).map((c) => (
                        <li key={c.id} className="flex items-center gap-3">
                          <Avatar name={c.name} size="md" />
                          <span className="text-[17px] leading-snug text-neutral-700">
                            <span className="font-bold text-neutral-900">{c.name}</span>
                            {c.relationshipLabel && <span className="text-neutral-500"> ({c.relationshipLabel})</span>}, if there&apos;s no reply in 1 minute
                          </span>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-4 rounded-2xl bg-neutral-100 px-4 py-3 text-[15px] text-neutral-600">GCA does not call an ambulance. For urgent medical help, call 112.</p>
                  </div>
                </motion.section>

                <motion.section {...rise(3)} aria-labelledby="vitals-heading" className="rounded-[28px] border border-neutral-200/70 bg-surface p-6 shadow-card">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 id="vitals-heading" className="text-[22px] font-bold text-neutral-900">
                      Right now
                    </h2>
                    <Link href="/elder/health" className="pressable flex min-h-touch items-center gap-1 rounded-full px-3 text-[17px] font-bold text-primary hover:bg-primary-light">
                      More <ChevronRight className="h-5 w-5" aria-hidden="true" />
                    </Link>
                  </div>
                  {dashboard.telemetry ? (
                    <VitalTiles vitals={dashboard.telemetry} large />
                  ) : (
                    <p className="text-elder-body text-neutral-600">No wearable is linked yet. Ask your caregiver to set one up.</p>
                  )}
                </motion.section>
              </aside>
            </div>
          );
        }}
      </AsyncView>
    </div>
  );
}

function ProgressDots({ total, done }: { total: number; done: number }) {
  return (
    <span className="flex items-center gap-2 text-[16px] font-semibold text-neutral-500" aria-label={`${done} of ${total} doses done today`}>
      <span className="flex gap-1" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <motion.span
            key={i}
            initial={false}
            animate={{ scale: i < done ? 1 : 0.85 }}
            className={cn("h-2.5 w-2.5 rounded-full", i < done ? "bg-success" : "bg-neutral-300")}
          />
        ))}
      </span>
      {done}/{total}
    </span>
  );
}

function TodaySkeleton({ bare = false }: { bare?: boolean }) {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading">
      {!bare && <Skeleton className="h-16 w-2/3 max-w-md" />}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-32 rounded-[28px]" />
          <Skeleton className="h-56 rounded-[28px]" />
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="h-72 rounded-[28px]" />
          <Skeleton className="h-52 rounded-[28px]" />
        </div>
      </div>
    </div>
  );
}
