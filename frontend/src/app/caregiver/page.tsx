"use client";

import { useCallback } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, FlaskConical, Inbox, Pill, Siren, TriangleAlert, UserPlus, Users, WifiOff, type LucideIcon } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Avatar } from "@/components/ui/Avatar";
import { DeviceFreshnessDot, SeverityBadge } from "@/components/ui/StatusIndicator";
import { AlertQueue } from "@/components/domain/AlertQueue";
import { ALERT_STATUS_LABEL, ALERT_TYPE_LABEL, dayTime } from "@/lib/labels";
import { cn, timeAgo } from "@/lib/utils";
import type { Alert, CaregiverDashboard } from "@/types/api";

/**
 * Caregiver workspace home: what needs action now (open alerts, prioritised,
 * acknowledge inline), who is being looked after (roster with real device
 * freshness), and what happened recently. No invented metrics.
 */
export default function CaregiverDashboardPage() {
  const dash = useFetch<CaregiverDashboard>(() => ElderApi.caregiverDashboard(), []);
  const queue = useFetch<Alert[]>(() => AlertApi.list({ open: true, limit: 50 }), []);
  const refresh = useCallback(() => {
    dash.reload();
    queue.reload();
  }, [dash, queue]);
  for (const ev of ["alert.created", "alert.updated", "alert.acknowledged", "alert.escalated", "alert.resolved", "device.updated"]) {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed list, stable order
    useRealtimeEvent(ev, refresh);
  }

  const today = new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Overview" description={today} />

      <AsyncView data={dash.data} isLoading={dash.isLoading} error={dash.error} onRetry={dash.reload}>
        {(d) => (
          <>
            <StatStrip summary={d.summary} />

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
              <section aria-labelledby="queue-heading">
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 id="queue-heading" className="text-section-heading text-neutral-900">
                    Needs action
                  </h2>
                  <Link href="/caregiver/alerts" className="inline-flex min-h-touch items-center gap-1 text-secondary font-semibold text-primary">
                    All alerts <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
                <Card padding="none" className="overflow-hidden">
                  {queue.error ? (
                    <p className="p-5 text-secondary text-emergency">Could not load open alerts: {queue.error}</p>
                  ) : !queue.data ? (
                    <p className="p-5 text-secondary text-neutral-500">Loading open alerts…</p>
                  ) : queue.data.length === 0 ? (
                    <div className="flex items-center gap-3 p-5">
                      <Inbox className="h-5 w-5 text-neutral-400" aria-hidden="true" />
                      <p className="text-body text-neutral-700">No open alerts. Device freshness for each elder is shown on the right.</p>
                    </div>
                  ) : (
                    <AlertQueue alerts={queue.data} hrefBase="/caregiver/alerts" onChanged={refresh} />
                  )}
                </Card>
              </section>

              <div className="flex flex-col gap-6">
                <section aria-labelledby="roster-heading">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 id="roster-heading" className="text-section-heading text-neutral-900">
                      Elders
                    </h2>
                    <Link href="/caregiver/elders" className="inline-flex min-h-touch items-center gap-1 text-secondary font-semibold text-primary">
                      Manage <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                  {d.elders.length === 0 ? (
                    <Card className="flex flex-col items-center gap-2 py-8 text-center">
                      <UserPlus className="h-7 w-7 text-neutral-400" aria-hidden="true" />
                      <p className="text-body text-neutral-700">No elders are linked to you yet.</p>
                      <Link href="/caregiver/elders" className="text-secondary font-semibold text-primary">
                        Add an elder
                      </Link>
                    </Card>
                  ) : (
                    <Card padding="none">
                      <ul className="divide-y divide-neutral-200/70">
                        {d.elders.map((e) => (
                          <li key={e.id}>
                            <Link href={`/caregiver/elders/${e.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-neutral-100/60">
                              <Avatar name={e.name} size="sm" />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-body font-semibold text-neutral-900">{e.name}</span>
                                  {e.highestActiveSeverity && <SeverityBadge severity={e.highestActiveSeverity} />}
                                </div>
                                {e.device ? (
                                  <div className="flex flex-wrap items-center gap-x-3 text-secondary text-neutral-600">
                                    <DeviceFreshnessDot freshness={e.device.freshness} />
                                    {e.device.lastTelemetryAt && (
                                      <span>
                                        {e.device.lastHeartRate ?? "—"} BPM · SpO₂ {e.device.lastSpo2 ?? "—"}% · {timeAgo(e.device.lastTelemetryAt)}
                                      </span>
                                    )}
                                    {e.device.simulated && (
                                      <span className="inline-flex items-center gap-1 text-info">
                                        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                                        simulated
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-secondary text-neutral-600">No wearable assigned</p>
                                )}
                              </div>
                              <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  )}
                </section>

                <section aria-labelledby="activity-heading">
                  <h2 id="activity-heading" className="mb-2.5 text-section-heading text-neutral-900">
                    Recent activity
                  </h2>
                  <Card padding="none">
                    {d.recentActivity.length === 0 ? (
                      <p className="p-4 text-secondary text-neutral-500">No alerts recorded yet.</p>
                    ) : (
                      <ul className="divide-y divide-neutral-200/70">
                        {d.recentActivity.map((a) => (
                          <li key={a.id}>
                            <Link href={`/caregiver/alerts/${a.id}`} className="flex flex-col px-4 py-2.5 hover:bg-neutral-100/60">
                              <span className="text-secondary font-medium text-neutral-900">
                                {ALERT_TYPE_LABEL[a.type]} · {a.elderName}
                              </span>
                              <span className="text-caption text-neutral-600">
                                {ALERT_STATUS_LABEL[a.status]} · {dayTime(a.detectedAt)}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                </section>
              </div>
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}

function StatStrip({ summary }: { summary: CaregiverDashboard["summary"] }) {
  const items: { label: string; value: number; icon: LucideIcon; alert?: boolean; href: string }[] = [
    { label: "Open emergencies", value: summary.emergencyAlerts, icon: Siren, alert: summary.emergencyAlerts > 0, href: "/caregiver/alerts?severity=EMERGENCY" },
    { label: "Critical alerts", value: summary.criticalAlerts, icon: TriangleAlert, alert: summary.criticalAlerts > 0, href: "/caregiver/alerts?severity=CRITICAL" },
    { label: "Offline wearables", value: summary.devicesOffline, icon: WifiOff, alert: summary.devicesOffline > 0, href: "/caregiver/devices" },
    { label: "Doses due or missed", value: summary.medicationsNeedingAttention, icon: Pill, alert: summary.medicationsNeedingAttention > 0, href: "/caregiver/elders" },
    { label: "Elders", value: summary.totalElders, icon: Users, href: "/caregiver/elders" },
  ];
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-neutral-200 bg-neutral-200 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((it, i) => (
        <Link
          key={it.label}
          href={it.href}
          className={cn("flex items-center gap-3 bg-surface px-4 py-3 hover:bg-neutral-100/70", i === items.length - 1 && "col-span-2 sm:col-span-1")}
        >
          <it.icon className={cn("h-5 w-5 shrink-0", it.alert ? "text-emergency" : "text-neutral-400")} aria-hidden="true" />
          <div>
            <p className={cn("text-stat-sm tabular-nums", it.alert ? "text-emergency" : "text-neutral-900")}>{it.value}</p>
            <p className="text-caption text-neutral-600">{it.label}</p>
          </div>
        </Link>
      ))}
      {summaryAllClear(summary) && (
        <div className="col-span-full flex items-center gap-2 bg-surface px-4 py-2 text-caption text-neutral-600">
          <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
          No open emergencies or critical alerts. Check wearable freshness before assuming monitoring is active.
        </div>
      )}
    </div>
  );
}

function summaryAllClear(s: CaregiverDashboard["summary"]) {
  return s.emergencyAlerts === 0 && s.criticalAlerts === 0;
}
