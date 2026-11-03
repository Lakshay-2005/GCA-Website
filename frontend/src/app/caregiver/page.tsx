"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { CheckCheck, CheckCircle2, ChevronDown, ChevronRight, CircleCheckBig, FlaskConical, Keyboard, ShieldX, UserPlus } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useLiveDevice } from "@/hooks/useLiveDevice";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { SeverityBadge, DeviceFreshnessDot } from "@/components/ui/StatusIndicator";
import { useToast } from "@/components/ui/Toast";
import { ALERT_ICON, AlertQueue, AckCountdown, sortByPriority } from "@/components/domain/AlertQueue";
import { ALERT_STATUS_LABEL, ALERT_TYPE_LABEL, alertStage, dayTime, isAlertOpen } from "@/lib/labels";
import { cn, timeAgo } from "@/lib/utils";
import type { Alert, AlertTimelineEvent, CaregiverDashboard } from "@/types/api";

function useIsWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1280px)");
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

/**
 * Caregiver "Now": a triage inbox. Open alerts first (urgent on top, live
 * escalation countdown, acknowledge inline), the people you look after, and
 * earlier activity grouped and folded away. On wide screens the selected alert
 * opens in a detail pane beside the queue (J/K to move, A to acknowledge).
 */
export default function CaregiverDashboardPage() {
  const dash = useFetch<CaregiverDashboard>(() => ElderApi.caregiverDashboard(), []);
  const queue = useFetch<Alert[]>(() => AlertApi.list({ open: true, limit: 50 }), []);
  const { reload: reloadDash } = dash;
  const { reload: reloadQueue } = queue;
  const refresh = useCallback(() => {
    reloadDash();
    reloadQueue();
  }, [reloadDash, reloadQueue]);
  useRealtimeEvent("alert.created", refresh);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.escalated", refresh);
  useRealtimeEvent("alert.resolved", refresh);
  useRealtimeEvent("device.updated", refresh);
  useRealtimeEvent("telemetry.updated", reloadDash);
  useLiveDevice(reloadDash, 30_000);

  const wide = useIsWide();
  const open = useMemo(() => sortByPriority(queue.data ?? []), [queue.data]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = open.find((a) => a.id === selectedId) ?? (wide ? open[0] : undefined);
  const { showToast } = useToast();

  // Keyboard triage on wide screens: J/K move, A acknowledges the selected alert.
  useEffect(() => {
    if (!wide) return;
    const onKey = async (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = open.findIndex((a) => a.id === selected?.id);
      if (e.key === "j" && open.length) setSelectedId(open[Math.min(open.length - 1, i + 1)]!.id);
      if (e.key === "k" && open.length) setSelectedId(open[Math.max(0, i - 1)]!.id);
      if (e.key === "a" && selected && !selected.acknowledgedAt) {
        try {
          await AlertApi.acknowledge(selected.id);
          showToast("Acknowledged.", "success");
        } catch (err) {
          showToast(err instanceof ApiClientError ? err.message : "Could not acknowledge.", "error");
        }
        refresh();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wide, open, selected, refresh, showToast]);

  const today = new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-[14px] font-medium text-neutral-500">{today}</p>
        <h1 className="text-[30px] font-bold leading-tight tracking-tight text-neutral-900 sm:text-[36px]">
          {queue.data === null ? "Checking…" : open.length === 0 ? "All quiet right now" : `${open.length} ${open.length === 1 ? "thing needs" : "things need"} you`}
        </h1>
        {dash.data && <SummaryLine summary={dash.data.summary} />}
      </header>

      <AsyncView data={dash.data} isLoading={dash.isLoading} error={dash.error} onRetry={reloadDash} loadingFallback={<DashSkeleton />}>
        {(d) => (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-6">
              <section aria-labelledby="queue-heading">
                <SectionTitle id="queue-heading" title="Needs you" count={open.length} href="/caregiver/alerts" linkLabel="All alerts" />
                {queue.error ? (
                  <p className="rounded-[18px] bg-emergency-light p-4 text-[14px] text-emergency">Could not load open alerts: {queue.error}</p>
                ) : queue.data === null ? (
                  <Skeleton className="h-24 rounded-[18px]" />
                ) : open.length === 0 ? (
                  <div className="flex items-center gap-3 rounded-[18px] border border-dashed border-neutral-300 p-5">
                    <CheckCircle2 className="h-6 w-6 text-success" aria-hidden="true" />
                    <p className="text-[15px] text-neutral-600">No open alerts. Check each person&apos;s wearable below before assuming monitoring is live.</p>
                  </div>
                ) : (
                  <AlertQueue alerts={open} hrefBase="/caregiver/alerts" onChanged={refresh} selectedId={wide ? selected?.id : null} onSelect={wide ? (a) => setSelectedId(a.id) : undefined} />
                )}
              </section>

              <PeopleList elders={d.elders} />
              <EarlierToday activity={d.recentActivity} />
            </div>

            {wide && (
              <div className="min-w-0 xl:sticky xl:top-8 xl:self-start">
                <AnimatePresence mode="wait">
                  {selected ? (
                    <AlertDetailPane key={selected.id} alert={selected} onChanged={refresh} />
                  ) : (
                    <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex min-h-[420px] flex-col items-center justify-center gap-3 rounded-[24px] border border-dashed border-neutral-300 p-10 text-center">
                      <CircleCheckBig className="h-10 w-10 text-success" strokeWidth={1.75} aria-hidden="true" />
                      <p className="text-[18px] font-bold text-neutral-900">Nothing to triage</p>
                      <p className="max-w-sm text-[14px] text-neutral-500">New alerts appear here instantly, with a countdown before they escalate to family.</p>
                      <p className="mt-2 flex items-center gap-2 text-[12px] text-neutral-400">
                        <Keyboard className="h-4 w-4" aria-hidden="true" /> J / K to move · A to acknowledge
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}
      </AsyncView>
    </div>
  );
}

function SummaryLine({ summary }: { summary: CaregiverDashboard["summary"] }) {
  const parts = [
    `${summary.totalElders} ${summary.totalElders === 1 ? "person" : "people"} in your care`,
    summary.devicesOffline ? `${summary.devicesOffline} wearable${summary.devicesOffline === 1 ? "" : "s"} offline` : "wearables reporting",
    summary.medicationsNeedingAttention ? `${summary.medicationsNeedingAttention} dose${summary.medicationsNeedingAttention === 1 ? "" : "s"} due or missed` : "no doses overdue",
  ];
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-[15px] text-neutral-500">
      {parts.map((p, i) => (
        <span key={p} className={cn((p.includes("offline") || p.includes("missed")) && "font-semibold text-warning")}>
          {i > 0 && <span className="mr-2 text-neutral-300">·</span>}
          {p}
        </span>
      ))}
    </p>
  );
}

function SectionTitle({ id, title, count, href, linkLabel }: { id: string; title: string; count?: number; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 id={id} className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wider text-neutral-500">
        {title}
        {count !== undefined && count > 0 && <span className="rounded-full bg-emergency px-2 py-0.5 text-[11px] text-white">{count}</span>}
      </h2>
      {href && (
        <Link href={href} className="pressable inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 text-[13px] font-semibold text-primary hover:bg-primary-light">
          {linkLabel} <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function PeopleList({ elders }: { elders: CaregiverDashboard["elders"] }) {
  return (
    <section aria-labelledby="people-heading">
      <SectionTitle id="people-heading" title="People" href="/caregiver/elders" linkLabel="Manage" />
      {elders.length === 0 ? (
        <Link href="/caregiver/elders" className="flex items-center gap-3 rounded-[18px] border border-dashed border-neutral-300 p-5 text-[15px] font-semibold text-primary">
          <UserPlus className="h-5 w-5" aria-hidden="true" /> Add the first person you care for
        </Link>
      ) : (
        <ul className="flex flex-col gap-2">
          {elders.map((e) => (
            <li key={e.id}>
              <Link href={`/caregiver/elders/${e.id}`} className="pressable group flex items-center gap-3 rounded-[18px] border border-neutral-200/80 bg-surface p-3.5 hover:border-neutral-300">
                <Avatar name={e.name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-bold text-neutral-900">{e.name}</span>
                    {e.highestActiveSeverity && <SeverityBadge severity={e.highestActiveSeverity} />}
                  </div>
                  {e.device ? (
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] text-neutral-500">
                      <DeviceFreshnessDot freshness={e.device.freshness} />
                      {e.device.lastTelemetryAt && (
                        <span className="tabular">
                          ♥ {e.device.lastHeartRate ?? "—"} · O₂ {e.device.lastSpo2 ?? "—"}% · {timeAgo(e.device.lastTelemetryAt)}
                        </span>
                      )}
                      {e.device.simulated && (
                        <span className="inline-flex items-center gap-1 text-info">
                          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" /> simulated
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-[13px] text-neutral-500">No wearable assigned</p>
                  )}
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Closed alerts grouped by person + type so repeats read as one line ("×4"), folded by default. */
function EarlierToday({ activity }: { activity: CaregiverDashboard["recentActivity"] }) {
  const [openList, setOpenList] = useState(false);
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; first: (typeof activity)[number]; count: number }>();
    for (const a of activity.filter((x) => !isAlertOpen(x as unknown as Alert))) {
      const key = `${a.elderId}:${a.type}:${a.status}`;
      const g = map.get(key);
      if (g) g.count += 1;
      else map.set(key, { key, first: a, count: 1 });
    }
    return [...map.values()];
  }, [activity]);
  if (!groups.length) return null;
  const total = groups.reduce((n, g) => n + g.count, 0);

  return (
    <section aria-labelledby="earlier-heading">
      <button
        id="earlier-heading"
        onClick={() => setOpenList((v) => !v)}
        aria-expanded={openList}
        className="pressable flex w-full items-center justify-between rounded-[14px] px-1 py-2 text-[13px] font-bold uppercase tracking-wider text-neutral-500 hover:text-neutral-800"
      >
        <span>Earlier · {total} closed</span>
        <ChevronDown className={cn("h-4 w-4 transition-transform duration-200", openList && "rotate-180")} aria-hidden="true" />
      </button>
      <AnimatePresence initial={false}>
        {openList && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden rounded-[18px] border border-neutral-200/80 bg-surface"
          >
            {groups.map(({ key, first, count }) => (
              <li key={key} className="border-b border-neutral-200/60 last:border-0">
                <Link href={`/caregiver/alerts/${first.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-neutral-100/70">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold text-neutral-800">
                      {ALERT_TYPE_LABEL[first.type]} · {first.elderName}
                      {count > 1 && <span className="ml-1.5 rounded-full bg-neutral-100 px-1.5 text-[12px] font-bold text-neutral-600">×{count}</span>}
                    </span>
                    <span className="block text-[12.5px] text-neutral-500">
                      {ALERT_STATUS_LABEL[first.status]} · latest {dayTime(first.detectedAt)}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </section>
  );
}

/** Wide-screen detail for the selected alert: what, who, when, the next action, and the timeline. */
function AlertDetailPane({ alert, onChanged }: { alert: Alert; onChanged: () => void }) {
  const timeline = useFetch<AlertTimelineEvent[]>(() => AlertApi.timeline(alert.id), [alert.id, alert.status, alert.acknowledgedAt]);
  const [busy, setBusy] = useState<"ack" | "resolve" | "false" | null>(null);
  const [closing, setClosing] = useState<"resolve" | "false" | null>(null);
  const [note, setNote] = useState("");
  const { showToast } = useToast();
  const Icon = ALERT_ICON[alert.type];
  const urgent = alert.severity === "EMERGENCY";
  const awaiting = !alert.acknowledgedAt && alert.ackDeadlineAt && !alert.trustedContactNotifiedAt;

  async function act(kind: "ack" | "resolve" | "false") {
    setBusy(kind);
    try {
      if (kind === "ack") await AlertApi.acknowledge(alert.id);
      if (kind === "resolve") await AlertApi.resolve(alert.id, note || undefined);
      if (kind === "false") await AlertApi.falsePositive(alert.id, note || undefined);
      showToast(kind === "ack" ? "Acknowledged." : kind === "resolve" ? "Resolved." : "Marked as a false alarm.", "success");
      setClosing(null);
      setNote("");
      onChanged();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not update the alert.", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <motion.article
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -8 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden rounded-[24px] border border-neutral-200/80 bg-surface shadow-card"
      aria-label="Selected alert"
    >
      <div className={cn("p-6", urgent ? "bg-gradient-to-br from-red-50 to-rose-50 dark:from-red-500/10 dark:to-transparent" : "bg-surface-2")}>
        <div className="flex items-start gap-4">
          <span className={cn("flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl", urgent ? "pulse-ring bg-emergency text-white" : "bg-neutral-100 text-neutral-600")}>
            <Icon className="h-7 w-7" strokeWidth={2.25} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={alert.severity} />
              {awaiting && alert.ackDeadlineAt && <AckCountdown deadline={alert.ackDeadlineAt} />}
            </div>
            <h2 className="mt-1.5 text-[26px] font-bold leading-tight tracking-tight text-neutral-900">
              {ALERT_TYPE_LABEL[alert.type]}
              {alert.elder?.user.name && <span className="text-neutral-500"> · {alert.elder.user.name}</span>}
            </h2>
            <p className="mt-1 text-[14px] text-neutral-600">
              Detected {dayTime(alert.detectedAt)} · {alertStage(alert)}
            </p>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {closing ? (
            <motion.div key="close" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-5 flex flex-col gap-2">
              <label htmlFor="close-note" className="text-[13px] font-semibold text-neutral-700">
                {closing === "resolve" ? "What happened? (optional)" : "Why is this a false alarm? (optional)"}
              </label>
              <textarea
                id="close-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="w-full rounded-xl border border-neutral-200 bg-surface px-3 py-2 text-[14px] text-neutral-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void act(closing)} isLoading={busy === closing}>
                  {closing === "resolve" ? "Resolve alert" : "Mark false alarm"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setClosing(null)}>
                  Back
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div key="actions" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-5 flex flex-wrap gap-2">
              {!alert.acknowledgedAt && (
                <Button variant={urgent ? "emergency" : "primary"} onClick={() => void act("ack")} isLoading={busy === "ack"}>
                  <CheckCheck className="h-4 w-4" aria-hidden="true" /> Acknowledge <kbd className="ml-1 rounded bg-white/20 px-1.5 text-[11px]">A</kbd>
                </Button>
              )}
              <Button variant={alert.acknowledgedAt ? "primary" : "secondary"} onClick={() => setClosing("resolve")}>
                <CircleCheckBig className="h-4 w-4" aria-hidden="true" /> Resolve
              </Button>
              <Button variant="ghost" onClick={() => setClosing("false")}>
                <ShieldX className="h-4 w-4" aria-hidden="true" /> False alarm
              </Button>
              <Link href={`/caregiver/alerts/${alert.id}`} className="pressable ml-auto inline-flex min-h-touch items-center gap-1 rounded-xl px-3 text-[14px] font-semibold text-primary hover:bg-primary-light">
                Full details <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="border-t border-neutral-200/70 p-6">
        <h3 className="mb-4 text-[13px] font-bold uppercase tracking-wider text-neutral-500">Timeline</h3>
        {timeline.data === null ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : (
          <ol className="relative flex flex-col gap-4 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-px before:bg-neutral-200">
            {timeline.data.map((ev, i) => (
              <motion.li key={ev.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }} className="relative flex gap-4 pl-0">
                <span className={cn("relative z-10 mt-1 h-[15px] w-[15px] shrink-0 rounded-full border-[3px] border-surface", i === timeline.data!.length - 1 ? "bg-primary" : "bg-neutral-300")} />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-neutral-800">{ev.message}</p>
                  <p className="text-[12.5px] text-neutral-500">
                    {new Date(ev.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}
                    {ev.actor && ` · ${ev.actor.name}`}
                  </p>
                </div>
              </motion.li>
            ))}
          </ol>
        )}
      </div>
    </motion.article>
  );
}

function DashSkeleton() {
  return (
    <div className="grid gap-6 xl:grid-cols-[420px_minmax(0,1fr)]" role="status" aria-label="Loading">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-24 rounded-[18px]" />
        <Skeleton className="h-20 rounded-[18px]" />
        <Skeleton className="h-20 rounded-[18px]" />
      </div>
      <Skeleton className="hidden h-[420px] rounded-[24px] xl:block" />
    </div>
  );
}
