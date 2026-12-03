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
import { Illustration, type IllustrationName } from "@/components/brand/Illustration";
import type { ElderDashboard, TrustedContactView } from "@/types/api";

/** Status hero: a calm tint per state, an icon chip with the word, and a gouache object. */
const STATUS_TONE: Record<ElderStatusTone, { band: string; chip: string; icon: LucideIcon; art: IllustrationName | null }> = {
  emergency: { band: "bg-emergency-light", chip: "bg-emergency text-white", icon: ShieldAlert, art: null },
  attention: { band: "bg-warning-light", chip: "bg-surface text-warning", icon: TriangleAlert, art: "reminder-card" },
  unknown: { band: "bg-neutral-100", chip: "bg-surface text-neutral-600", icon: HelpCircle, art: "wristband" },
  ok: { band: "bg-success-light", chip: "bg-surface text-success", icon: CheckCircle2, art: null },
};

/** Something warm for the time of day: morning chai, afternoon teapot, evening lamp. */
function artForNow(): IllustrationName {
  const hour = new Date().getHours();
  if (hour < 12) return "chai";
  if (hour < 17) return "teapot";
  return "lamp";
}

function greetingForNow(): string {
  const hour = new Date().getHours(); // device-local time, used only for a greeting
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

const rise = (i: number) => ({
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.3, delay: 0.04 * i, ease: [0.22, 1, 0.36, 1] as const },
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
          <p className="text-[18px] text-neutral-500">
            {greetingForNow()}, {firstName}
          </p>
          <h1 className="text-balance text-elder-heading text-neutral-900 sm:text-elder-display">{today}</h1>
        </div>
        <Link
          href="/elder/voice"
          aria-label="Talk to the voice assistant"
          className="pressable flex h-14 shrink-0 items-center gap-2 rounded-pill bg-primary px-5 text-[18px] font-extrabold text-white shadow-raised transition-colors hover:bg-primary-hover sm:px-6"
        >
          <Mic className="h-6 w-6" strokeWidth={2} aria-hidden="true" />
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
                    className={cn("leaf-frame relative flex min-h-[176px] items-center gap-5 overflow-hidden p-6 pr-4 sm:p-8 sm:pr-6", tone.band)}
                  >
                    <div className="min-w-0 flex-1">
                      <span className={cn("inline-flex items-center gap-2 rounded-pill py-1.5 pl-2 pr-3.5 text-[15px] font-extrabold", tone.chip)}>
                        <tone.icon className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
                        {status.tone === "ok" ? "All okay" : status.tone === "attention" ? "Needs a look" : "Not sure yet"}
                      </span>
                      <p className="mt-3 text-elder-heading text-neutral-900">{status.title}</p>
                      <p className="mt-1 text-[18px] text-neutral-700">{status.detail}</p>
                    </div>
                    <Illustration name={tone.art ?? artForNow()} priority size={200} className="hidden h-32 w-32 shrink-0 sm:block lg:h-36 lg:w-36" />
                  </motion.section>
                )}

                <motion.section {...rise(2)} aria-labelledby="next-heading" className="rounded-container border border-neutral-200/80 bg-surface p-6 shadow-card sm:p-7">
                  <div className="mb-5 flex items-center justify-between gap-4">
                    <h2 id="next-heading" className="flex items-center gap-2.5 text-[24px] font-semibold text-neutral-900">
                      <Pill className="h-6 w-6 text-primary" strokeWidth={1.75} aria-hidden="true" /> {next ? "Medicine to take now" : "Your medicine"}
                    </h2>
                    {todays.length > 0 && <DoseRing total={todays.length} done={done} />}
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
                      <span className="font-semibold text-neutral-900">{later.medicationName}</span> at {dayTime(later.scheduledFor).replace(/^Today /, "")}. Nothing to take right now.
                    </p>
                  ) : todays.length ? (
                    <p className="flex items-center gap-2 text-elder-body font-semibold text-success">
                      <CheckCircle2 className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" /> All of today&apos;s medicine is done
                    </p>
                  ) : (
                    <p className="text-elder-body text-neutral-600">No medicine is scheduled for today</p>
                  )}
                </motion.section>

                {todays.length > 1 && (
                  <motion.section {...rise(3)} aria-labelledby="today-heading" className="rounded-container border border-neutral-200/80 bg-surface p-6 shadow-card sm:p-7">
                    <div className="mb-1 flex items-center justify-between">
                      <h2 id="today-heading" className="text-[24px] font-semibold text-neutral-900">
                        Today&apos;s medicine
                      </h2>
                      <Link href="/elder/medications" className="flex min-h-touch items-center gap-1 rounded-pill px-3.5 text-[17px] font-bold text-primary transition-colors hover:bg-primary-light">
                        All <ChevronRight className="h-5 w-5" aria-hidden="true" />
                      </Link>
                    </div>
                    <DoseList doses={todays} large showMedication />
                  </motion.section>
                )}
              </div>

              <aside className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-8 lg:self-start" aria-label="Help and readings">
                <motion.section {...rise(2)} aria-labelledby="help-heading" className="rounded-container border border-neutral-200/80 bg-surface p-6 shadow-card">
                  <h2 id="help-heading" className="text-[24px] font-semibold text-neutral-900">
                    Need help?
                  </h2>
                  <Link
                    href="/elder/emergency"
                    className="pressable mt-4 flex min-h-[76px] items-center justify-center gap-3 rounded-pill bg-emergency px-5 text-[24px] font-extrabold text-white transition-colors hover:bg-emergency/90 focus-visible:ring-emergency"
                  >
                    <ShieldAlert className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
                    Get help now
                  </Link>
                  <div className="mt-5">
                    <p className="flex items-center gap-2 text-[17px] font-medium text-neutral-600">
                      <Users className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" /> Who gets told
                    </p>
                    <ol className="mt-3 flex flex-col gap-3">
                      <li className="flex items-center gap-3">
                        <span className="tabular flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-light text-[16px] font-bold text-primary-hover">1</span>
                        <span className="text-[17px] leading-snug text-neutral-700">
                          <span className="font-semibold text-neutral-900">Your caregiver</span>, right away, by app and SMS
                        </span>
                      </li>
                      {(contacts ?? []).slice(0, 3).map((c) => (
                        <li key={c.id} className="flex items-center gap-3">
                          <Avatar name={c.name} size="md" />
                          <span className="text-[17px] leading-snug text-neutral-700">
                            <span className="font-semibold text-neutral-900">{c.name}</span>
                            {c.relationshipLabel && <span className="text-neutral-500"> ({c.relationshipLabel})</span>}, if there&apos;s no reply in 1 minute
                          </span>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-4 rounded-2xl bg-neutral-100 px-4 py-3 text-[15px] text-neutral-600">GCA does not call an ambulance. For urgent medical help, call 112.</p>
                  </div>
                </motion.section>

                <motion.section {...rise(3)} aria-labelledby="vitals-heading" className="rounded-container border border-neutral-200/80 bg-surface p-6 shadow-card">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 id="vitals-heading" className="text-[24px] font-semibold text-neutral-900">
                      Right now
                    </h2>
                    <Link href="/elder/health" className="flex min-h-touch items-center gap-1 rounded-pill px-3.5 text-[17px] font-bold text-primary transition-colors hover:bg-primary-light">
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

/** Today's medicine as a ring: the share of doses taken, with the count in the middle. */
function DoseRing({ total, done }: { total: number; done: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const share = total ? done / total : 0;
  return (
    <span className="relative flex h-14 w-14 shrink-0 items-center justify-center" role="img" aria-label={`${done} of ${total} doses taken today`}>
      <svg viewBox="0 0 56 56" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" className="stroke-neutral-200" />
        <motion.circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          className={done === total ? "stroke-success" : "stroke-primary"}
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - share) }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <span className="tabular relative text-[15px] font-semibold text-neutral-900">
        {done}/{total}
      </span>
    </span>
  );
}

function TodaySkeleton({ bare = false }: { bare?: boolean }) {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading">
      {!bare && <Skeleton className="h-16 w-2/3 max-w-md" />}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col gap-6">
          <Skeleton className="leaf-frame h-44" />
          <Skeleton className="h-56 rounded-container" />
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="h-72 rounded-container" />
          <Skeleton className="h-52 rounded-container" />
        </div>
      </div>
    </div>
  );
}
