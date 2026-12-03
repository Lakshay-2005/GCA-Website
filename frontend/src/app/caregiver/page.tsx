"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  CircleCheckBig,
  FlaskConical,
  HeartPulse,
  Keyboard,
  ShieldX,
  UserPlus,
} from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useLiveDevice } from "@/hooks/useLiveDevice";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { Panel } from "@/components/ui/Panel";
import { CareLog, type CareLogTone } from "@/components/domain/CareLog";
import {
  SeverityBadge,
  DeviceFreshnessDot,
} from "@/components/ui/StatusIndicator";
import { useToast } from "@/components/ui/Toast";
import {
  ALERT_ICON,
  AlertQueue,
  AckCountdown,
  sortByPriority,
} from "@/components/domain/AlertQueue";
import {
  ALERT_STATUS_LABEL,
  ALERT_TYPE_LABEL,
  alertStage,
  dayTime,
  isAlertOpen,
} from "@/lib/labels";
import { cn, timeAgo } from "@/lib/utils";
import { Illustration } from "@/components/brand/Illustration";
import type {
  Alert,
  AlertTimelineEvent,
  CaregiverDashboard,
} from "@/types/api";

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
  const dash = useFetch<CaregiverDashboard>(
    () => ElderApi.caregiverDashboard(),
    [],
  );
  const queue = useFetch<Alert[]>(
    () => AlertApi.list({ open: true, limit: 50 }),
    [],
  );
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
  const selected =
    open.find((a) => a.id === selectedId) ?? (wide ? open[0] : undefined);
  const { showToast } = useToast();

  // Keyboard triage on wide screens: J/K move, A acknowledges the selected alert.
  useEffect(() => {
    if (!wide) return;
    const onKey = async (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (
        t.closest("input, textarea, select, [contenteditable]") ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      const i = open.findIndex((a) => a.id === selected?.id);
      if (e.key === "j" && open.length)
        setSelectedId(open[Math.min(open.length - 1, i + 1)]!.id);
      if (e.key === "k" && open.length)
        setSelectedId(open[Math.max(0, i - 1)]!.id);
      if (e.key === "a" && selected && !selected.acknowledgedAt) {
        try {
          await AlertApi.acknowledge(selected.id);
          showToast("Acknowledged.", "success");
        } catch (err) {
          showToast(
            err instanceof ApiClientError
              ? err.message
              : "Could not acknowledge.",
            "error",
          );
        }
        refresh();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wide, open, selected, refresh, showToast]);

  const today = new Date().toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-[14px] text-neutral-500">{today}</p>
        <h1 className="text-[30px] font-semibold leading-9 text-neutral-900 sm:text-[36px] sm:leading-[42px]">
          {queue.data === null
            ? "Checking alerts"
            : open.length === 0
              ? "No open alerts"
              : `${open.length} open ${open.length === 1 ? "alert needs" : "alerts need"} you`}
        </h1>
      </header>

      <AsyncView
        data={dash.data}
        isLoading={dash.isLoading}
        error={dash.error}
        onRetry={reloadDash}
        loadingFallback={<DashSkeleton />}
      >
        {(d) => (
          <div className="flex flex-col gap-6">
            {d.elders.length === 0 ? (
              <Link
                href="/caregiver/elders"
                className="flex items-center gap-3 rounded-2xl border border-dashed border-neutral-300 p-6 text-[15px] font-medium text-primary transition-colors hover:bg-primary-light"
              >
                <UserPlus
                  className="h-[18px] w-[18px]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />{" "}
                Add the first person you care for
              </Link>
            ) : (
              d.elders.map((e) => (
                <CareHero
                  key={e.id}
                  elder={e}
                  openAlerts={open.filter((a) => a.elderId === e.id)}
                  dosesToCheck={d.summary.medicationsNeedingAttention}
                  single={d.elders.length === 1}
                />
              ))
            )}

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
              <div className="flex min-w-0 flex-col gap-6">
                <Panel
                  id="queue-heading"
                  title="Open alerts"
                  meta={open.length || undefined}
                  href="/caregiver/alerts"
                  linkLabel="All alerts"
                  bodyClassName="p-3 sm:p-4"
                >
                  {queue.error ? (
                    <p className="rounded-xl bg-emergency-light p-4 text-[14px] text-emergency">
                      Could not load open alerts: {queue.error}
                    </p>
                  ) : queue.data === null ? (
                    <Skeleton className="h-24 rounded-xl" />
                  ) : open.length === 0 ? (
                    <div className="leaf-frame-sm flex items-center gap-4 bg-success-light/70 p-4">
                      <Illustration name="plant" size={120} className="h-16 w-16 shrink-0" />
                      <p className="text-[14px] text-neutral-700">
                        <span className="block font-display text-[18px] font-semibold text-neutral-900">All calm</span>
                        Nothing needs you. A fall from the wearable appears here
                        within seconds, with a countdown before family is told.
                      </p>
                    </div>
                  ) : (
                    <AlertQueue
                      alerts={open}
                      hrefBase="/caregiver/alerts"
                      onChanged={refresh}
                      selectedId={wide ? selected?.id : null}
                      onSelect={wide ? (a) => setSelectedId(a.id) : undefined}
                    />
                  )}
                </Panel>
                <ActivityLog activity={d.recentActivity} />
              </div>

              {wide && (
                <div className="min-w-0 xl:sticky xl:top-8 xl:self-start">
                  <AnimatePresence mode="wait">
                    {selected ? (
                      <AlertDetailPane
                        key={selected.id}
                        alert={selected}
                        onChanged={refresh}
                      />
                    ) : (
                      <motion.div
                        key="empty"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="flex min-h-[360px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-neutral-300 p-10 text-center"
                      >
                        <CircleCheckBig
                          className="h-8 w-8 text-success"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                        <p className="text-[17px] font-semibold text-neutral-900">
                          Nothing to triage
                        </p>
                        <p className="max-w-sm text-[14px] text-neutral-500">
                          The selected alert opens here, with its timeline and
                          the next action
                        </p>
                        <p className="mt-2 flex items-center gap-2 text-[12px] text-neutral-500">
                          <Keyboard
                            className="h-4 w-4"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <kbd className="rounded border border-neutral-300 px-1.5 font-mono text-[11px]">
                            J
                          </kbd>
                          <kbd className="rounded border border-neutral-300 px-1.5 font-mono text-[11px]">
                            K
                          </kbd>{" "}
                          move
                          <kbd className="ml-1 rounded border border-neutral-300 px-1.5 font-mono text-[11px]">
                            A
                          </kbd>{" "}
                          acknowledge
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </div>
        )}
      </AsyncView>
    </div>
  );
}

type DashElder = CaregiverDashboard["elders"][number];

/**
 * The live card for one person: is the wearable watching, what it last read, and what needs you.
 * This is the one rich element on the screen; everything else stays quiet.
 */
function CareHero({
  elder,
  openAlerts,
  dosesToCheck,
  single,
}: {
  elder: DashElder;
  openAlerts: Alert[];
  dosesToCheck: number;
  single: boolean;
}) {
  const dev = elder.device;
  const live = dev?.freshness === "ONLINE";
  const urgent = openAlerts.some((a) => a.severity === "EMERGENCY");
  const state = urgent
    ? {
        text: "Possible emergency, waiting for you",
        dot: "bg-emergency",
        tone: "text-emergency",
      }
    : openAlerts.length
      ? {
          text: `${openAlerts.length} open ${openAlerts.length === 1 ? "alert" : "alerts"}`,
          dot: "bg-warning",
          tone: "text-warning",
        }
      : !dev
        ? {
            text: "No wearable assigned",
            dot: "bg-neutral-400",
            tone: "text-neutral-600",
          }
        : live
          ? {
              text: "All clear, fall detection live",
              dot: "bg-success",
              tone: "text-success",
            }
          : {
              text:
                dev.freshness === "STALE"
                  ? "Wearable readings delayed"
                  : "Wearable offline, falls are not detected",
              dot: "bg-warning",
              tone: "text-warning",
            };

  return (
    <section
      aria-label={`${elder.name} status`}
      className={cn(
        "overflow-hidden rounded-2xl border bg-surface shadow-card",
        urgent ? "border-emergency/40" : "border-neutral-200/80",
      )}
    >
      <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
        <Link
          href={`/caregiver/elders/${elder.id}`}
          className="group flex min-w-0 items-center gap-4"
        >
          <Avatar name={elder.name} size="xl" />
          <div className="min-w-0">
            <p className="truncate text-[22px] font-semibold leading-7 text-neutral-900 group-hover:underline">
              {elder.name}
            </p>
            <p
              className={cn(
                "mt-1 flex items-center gap-2 text-[14px] font-medium",
                state.tone,
              )}
            >
              <span className="relative flex h-2 w-2" aria-hidden="true">
                {live && !openAlerts.length && (
                  <span
                    className={cn(
                      "absolute inline-flex h-full w-full animate-ping rounded-full opacity-60",
                      state.dot,
                    )}
                  />
                )}
                <span
                  className={cn(
                    "relative inline-flex h-2 w-2 rounded-full",
                    state.dot,
                  )}
                />
              </span>
              {state.text}
            </p>
          </div>
        </Link>

        <dl className="grid grid-cols-2 gap-4 border-neutral-200/70 lg:border-l lg:pl-6">
          <div>
            <dt className="flex items-center gap-1.5 text-[13px] text-neutral-500">
              <HeartPulse
                className="h-4 w-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />{" "}
              Heart rate
            </dt>
            <dd className="tabular mt-1 text-[32px] font-semibold leading-9 text-neutral-900">
              {dev?.lastHeartRate ?? "–"}
              <span className="ml-1 text-[14px] font-normal text-neutral-500">
                bpm
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-neutral-500">Oxygen (SpO₂)</dt>
            <dd className="tabular mt-1 text-[32px] font-semibold leading-9 text-neutral-900">
              {dev?.lastSpo2 ?? "–"}
              <span className="ml-1 text-[14px] font-normal text-neutral-500">
                %
              </span>
            </dd>
          </div>
          <p className="col-span-2 -mt-2 text-[13px] text-neutral-500">
            {dev?.lastTelemetryAt
              ? `Last reading ${timeAgo(dev.lastTelemetryAt)}`
              : "No readings yet"}
            {dev?.simulated && (
              <span className="ml-2 inline-flex items-center gap-1">
                <FlaskConical
                  className="h-3.5 w-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />{" "}
                simulated
              </span>
            )}
          </p>
        </dl>

        <ul className="grid grid-cols-3 gap-2 border-neutral-200/70 text-[13px] lg:grid-cols-1 lg:gap-3 lg:border-l lg:pl-6">
          <li className="flex flex-col lg:flex-row lg:items-center lg:justify-between">
            <span className="text-neutral-500">Open alerts</span>
            <span
              className={cn(
                "tabular font-mono text-[15px]",
                openAlerts.length
                  ? "font-semibold text-emergency"
                  : "text-neutral-900",
              )}
            >
              {openAlerts.length}
            </span>
          </li>
          <li className="flex flex-col lg:flex-row lg:items-center lg:justify-between">
            <span className="text-neutral-500">Doses to check</span>
            <span
              className={cn(
                "tabular font-mono text-[15px]",
                dosesToCheck && single
                  ? "font-semibold text-warning"
                  : "text-neutral-900",
              )}
            >
              {single ? dosesToCheck : "–"}
            </span>
          </li>
          <li className="flex flex-col lg:flex-row lg:items-center lg:justify-between">
            <span className="text-neutral-500">Wearable</span>
            <span className="text-[14px] text-neutral-900">
              {dev ? <DeviceFreshnessDot freshness={dev.freshness} /> : "None"}
            </span>
          </li>
        </ul>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-neutral-200/70 bg-surface-2 px-5 py-3 text-[13px] sm:px-6">
        <Link
          href={`/caregiver/elders/${elder.id}/medications`}
          className="font-medium text-primary hover:underline"
        >
          Medicine calendar
        </Link>
        <Link
          href={`/caregiver/elders/${elder.id}/profile`}
          className="font-medium text-primary hover:underline"
        >
          Emergency settings
        </Link>
        {dev && (
          <Link
            href={`/caregiver/devices/${dev.id}`}
            className="font-medium text-primary hover:underline"
          >
            Wearable
          </Link>
        )}
      </div>
    </section>
  );
}

const LOG_TONE = (
  a: CaregiverDashboard["recentActivity"][number],
): CareLogTone => {
  if (a.status === "FALSE_POSITIVE" || a.status === "CANCELLED")
    return "neutral";
  if (a.status === "RESOLVED") return "ok";
  return a.severity === "EMERGENCY" || a.severity === "CRITICAL"
    ? "emergency"
    : "warning";
};

/** Everything that happened recently, open or closed, as a timed care log. */
function ActivityLog({
  activity,
}: {
  activity: CaregiverDashboard["recentActivity"];
}) {
  const entries = activity.slice(0, 8).map((a) => ({
    id: a.id,
    at: a.detectedAt,
    tone: LOG_TONE(a),
    title: `${ALERT_TYPE_LABEL[a.type]} · ${a.elderName}`,
    detail: isAlertOpen(a as unknown as Alert)
      ? `Open · ${ALERT_STATUS_LABEL[a.status]}`
      : ALERT_STATUS_LABEL[a.status],
    href: `/caregiver/alerts/${a.id}`,
  }));
  return (
    <Panel
      id="log-heading"
      title="Activity log"
      meta={activity.length || undefined}
      href="/caregiver/alerts"
      linkLabel="History"
    >
      <CareLog entries={entries} empty="No alerts in the last few days" />
    </Panel>
  );
}

/** Wide-screen detail for the selected alert: what, who, when, the next action, and the timeline. */
function AlertDetailPane({
  alert,
  onChanged,
}: {
  alert: Alert;
  onChanged: () => void;
}) {
  const timeline = useFetch<AlertTimelineEvent[]>(
    () => AlertApi.timeline(alert.id),
    [alert.id, alert.status, alert.acknowledgedAt],
  );
  const [busy, setBusy] = useState<"ack" | "resolve" | "false" | null>(null);
  const [closing, setClosing] = useState<"resolve" | "false" | null>(null);
  const [note, setNote] = useState("");
  const { showToast } = useToast();
  const Icon = ALERT_ICON[alert.type];
  const urgent = alert.severity === "EMERGENCY";
  const awaiting =
    !alert.acknowledgedAt &&
    alert.ackDeadlineAt &&
    !alert.trustedContactNotifiedAt;

  async function act(kind: "ack" | "resolve" | "false") {
    setBusy(kind);
    try {
      if (kind === "ack") await AlertApi.acknowledge(alert.id);
      if (kind === "resolve")
        await AlertApi.resolve(alert.id, note || undefined);
      if (kind === "false")
        await AlertApi.falsePositive(alert.id, note || undefined);
      showToast(
        kind === "ack"
          ? "Acknowledged."
          : kind === "resolve"
            ? "Resolved."
            : "Marked as a false alarm.",
        "success",
      );
      setClosing(null);
      setNote("");
      onChanged();
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : "Could not update the alert.",
        "error",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="overflow-hidden rounded-2xl border border-neutral-200/80 bg-surface shadow-card"
      aria-label="Selected alert"
    >
      <div
        className={cn(
          "p-6",
          urgent ? "bg-emergency-light/60" : "bg-surface-2",
        )}
      >
        <div className="flex items-start gap-4">
          <span
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl",
              urgent
                ? "pulse-ring bg-emergency text-white"
                : "bg-neutral-100 text-neutral-600",
            )}
          >
            <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={alert.severity} />
              {awaiting && alert.ackDeadlineAt && (
                <AckCountdown deadline={alert.ackDeadlineAt} />
              )}
            </div>
            <h2 className="mt-2 text-[24px] font-semibold leading-8 text-neutral-900">
              {ALERT_TYPE_LABEL[alert.type]}
              {alert.elder?.user.name && (
                <span className="text-neutral-500">
                  {" "}
                  · {alert.elder.user.name}
                </span>
              )}
            </h2>
            <p className="mt-1 text-[14px] text-neutral-600">
              Detected {dayTime(alert.detectedAt)} · {alertStage(alert)}
            </p>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {closing ? (
            <motion.div
              key="close"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-5 flex flex-col gap-2"
            >
              <label
                htmlFor="close-note"
                className="text-[13px] font-semibold text-neutral-700"
              >
                {closing === "resolve"
                  ? "What happened? (optional)"
                  : "Why is this a false alarm? (optional)"}
              </label>
              <textarea
                id="close-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="w-full rounded-xl border border-neutral-200 bg-surface px-3 py-2 text-[14px] text-neutral-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => void act(closing)}
                  isLoading={busy === closing}
                >
                  {closing === "resolve" ? "Resolve alert" : "Mark false alarm"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setClosing(null)}
                >
                  Back
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="actions"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-5 flex flex-wrap gap-2"
            >
              {!alert.acknowledgedAt && (
                <Button
                  variant={urgent ? "emergency" : "primary"}
                  onClick={() => void act("ack")}
                  isLoading={busy === "ack"}
                >
                  <CheckCheck className="h-4 w-4" aria-hidden="true" />{" "}
                  Acknowledge{" "}
                  <kbd className="ml-1 rounded border border-white/30 px-1.5 font-mono text-[11px]">
                    A
                  </kbd>
                </Button>
              )}
              <Button
                variant={alert.acknowledgedAt ? "primary" : "secondary"}
                onClick={() => setClosing("resolve")}
              >
                <CircleCheckBig className="h-4 w-4" aria-hidden="true" />{" "}
                Resolve
              </Button>
              <Button variant="ghost" onClick={() => setClosing("false")}>
                <ShieldX className="h-4 w-4" aria-hidden="true" /> False alarm
              </Button>
              <Link
                href={`/caregiver/alerts/${alert.id}`}
                className="ml-auto inline-flex min-h-touch items-center gap-1 rounded-xl px-3 text-[14px] font-medium text-primary transition-colors hover:bg-primary-light"
              >
                Full details{" "}
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="border-t border-neutral-200/70 p-6">
        <h3 className="mb-4 text-[15px] font-semibold text-neutral-900">
          Timeline
        </h3>
        {timeline.data === null ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : (
          <ol className="relative flex flex-col gap-4 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-px before:bg-neutral-200">
            {timeline.data.map((ev, i) => (
              <li key={ev.id} className="relative flex gap-4 pl-0">
                <span
                  className={cn(
                    "relative z-10 mt-1 h-[15px] w-[15px] shrink-0 rounded-full border-[3px] border-surface",
                    i === timeline.data!.length - 1
                      ? "bg-primary"
                      : "bg-neutral-300",
                  )}
                />
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-neutral-800">
                    {ev.message}
                  </p>
                  <p className="text-[12.5px] text-neutral-500">
                    <span className="tabular font-mono">
                      {new Date(ev.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                        hour12: false,
                      })}
                    </span>
                    {ev.actor && ` · ${ev.actor.name}`}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </motion.article>
  );
}

function DashSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading">
      <Skeleton className="h-[188px] rounded-2xl" />
      <div className="grid gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="hidden h-[360px] rounded-2xl xl:block" />
      </div>
    </div>
  );
}
