"use client";

import { Activity, Bell, Cpu, Database, MessageSquare, RefreshCw, Server, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader, Stat } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Table } from "@/components/ui/Table";
import { DELIVERY_STATUS_META } from "@/lib/severity";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import type { DeliveryStatus, SystemHealth } from "@/types/api";

type Tone = "ok" | "warn" | "bad" | "neutral";

const TONE_CLASS: Record<Tone, { dot: string; text: string }> = {
  ok: { dot: "bg-success", text: "text-success" },
  warn: { dot: "bg-warning", text: "text-warning" },
  bad: { dot: "bg-emergency", text: "text-emergency" },
  neutral: { dot: "bg-neutral-400", text: "text-neutral-700" },
};

function toneFor(status: string): Tone {
  const s = status.toUpperCase();
  if (s === "OK" || s === "CONFIGURED") return "ok";
  if (s === "DOWN" || s === "MISCONFIGURED" || s === "FAILED") return "bad";
  if (s === "SIMULATED" || s === "DISABLED" || s === "NOT_CONFIGURED") return "neutral";
  return "warn";
}

/**
 * Operations console: platform health derived from live checks and observed
 * results (no hard-coded "OK"), with no elder health data and no secrets.
 */
export default function AdminDashboardPage() {
  const { data, isLoading, error, reload } = useFetch<SystemHealth>(() => AdminApi.systemHealth(), []);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-page-heading text-neutral-900">System health</h1>
          {data && <p className="text-caption text-neutral-500">Checked {formatDateTime(data.generatedAt)}</p>}
        </div>
        <Button variant="secondary" size="sm" onClick={reload}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Re-check
        </Button>
      </div>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload}>
        {(h) => (
          <>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
              <StatusTile label="API" status={h.backend.status} icon={Server} detail={`Up ${Math.round(h.backend.uptimeSeconds / 60)} min · ${h.backend.nodeEnv}`} />
              <StatusTile
                label="Database"
                status={h.database.status}
                icon={Database}
                detail={h.database.latencyMs !== null ? `${h.database.latencyMs} ms round trip` : "Unreachable"}
              />
              <StatusTile
                label={`Telemetry (${h.telemetry.mode})`}
                status={h.telemetry.status}
                icon={Activity}
                detail={`${h.telemetry.sources} source(s), ${h.telemetry.failingSources} failing`}
              />
              <StatusTile label={`SMS (${h.notifications.sms.provider})`} status={h.notifications.sms.status} icon={MessageSquare} detail={h.notifications.sms.state} />
            </div>

            {h.notifications.sms.problems.length > 0 && (
              <Card>
                <CardHeader title="SMS configuration notes" icon={TriangleAlert} />
                <ul className="list-disc space-y-1 pl-5 text-secondary text-neutral-700">
                  {h.notifications.sms.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </Card>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader title="External deliveries (24 h)" icon={Bell} subtitle="As confirmed by the provider" />
                {Object.keys(h.notifications.deliveriesLast24h).length === 0 ? (
                  <p className="text-secondary text-neutral-500">No external deliveries in the last 24 hours.</p>
                ) : (
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {Object.entries(h.notifications.deliveriesLast24h).map(([status, count]) => (
                      <div key={status}>
                        <dt className="text-caption text-neutral-500">{DELIVERY_STATUS_META[status as DeliveryStatus]?.label ?? status}</dt>
                        <dd className="text-stat-sm text-neutral-900">{count}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <p className="mt-3 text-caption text-neutral-500">Email: {h.notifications.email.provider} ({h.notifications.email.state}).</p>
              </Card>

              <Card>
                <CardHeader title="Telemetry polling" icon={Activity} />
                {Object.keys(h.telemetry.pollStatusCounts).length === 0 ? (
                  <p className="text-secondary text-neutral-500">No telemetry sources configured.</p>
                ) : (
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {Object.entries(h.telemetry.pollStatusCounts).map(([status, count]) => (
                      <div key={status}>
                        <dt className="text-caption text-neutral-500">{status.replace(/_/g, " ")}</dt>
                        <dd className="text-stat-sm text-neutral-900">{count}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <p className="mt-3 text-caption text-neutral-500">
                  Fallback read key {h.telemetry.readKeyConfigured ? "configured" : "not configured"} (per-device keys are configured on the device).
                </p>
              </Card>
            </div>

            <Card padding="none">
              <div className="px-5 pt-4">
                <CardHeader title="Background jobs (this instance)" icon={Cpu} />
              </div>
              <Table
                rowKey={(j) => j.name}
                rows={h.jobs}
                columns={[
                  { key: "name", header: "Job", render: (j) => j.name },
                  { key: "every", header: "Every", render: (j) => `${Math.round(j.intervalMs / 1000)} s` },
                  { key: "last", header: "Last finished", render: (j) => (j.lastFinishedAt ? timeAgo(j.lastFinishedAt) : "not yet") },
                  { key: "runs", header: "Runs / failures", render: (j) => `${j.runs} / ${j.failures}` },
                  {
                    key: "err",
                    header: "Last error",
                    render: (j) => (j.lastError ? <span className="text-emergency">{j.lastError}</span> : <span className="text-neutral-500">none</span>),
                  },
                ]}
              />
              {h.jobs.length === 0 && <p className="px-5 pb-4 text-secondary text-neutral-500">Background jobs are disabled on this instance (RUN_BACKGROUND_JOBS=false).</p>}
            </Card>

            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <Card>
                <Users className="mb-2 h-4 w-4 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                <Stat value={h.totalUsers} label="Active accounts" size="sm" />
              </Card>
              <Card>
                <Cpu className="mb-2 h-4 w-4 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                <Stat value={h.totalDevices} label="Devices" size="sm" />
              </Card>
              <Card>
                <TriangleAlert className="mb-2 h-4 w-4 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                <Stat value={h.activeSystemAlertCount} label="Open system alerts" size="sm" />
              </Card>
              <Card>
                <p className="mb-2 text-caption text-neutral-500">Devices by status</p>
                <ul className="space-y-0.5 text-secondary text-neutral-700">
                  {h.devicesByStatus.map((row) => (
                    <li key={row.status} className="flex justify-between">
                      <span>{row.status}</span>
                      <span className="font-semibold text-neutral-900">{row._count}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}

function StatusTile({ label, status, icon: Icon, detail }: { label: string; status: string; icon: LucideIcon; detail: string }) {
  const tone = TONE_CLASS[toneFor(status)];
  return (
    <Card padding="compact">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2 text-caption font-semibold text-neutral-600">
          <Icon className="h-4 w-4 text-neutral-400" strokeWidth={2} aria-hidden="true" />
          {label}
        </span>
        <span className={cn("h-2 w-2 rounded-pill", tone.dot)} aria-hidden="true" />
      </div>
      <p className={cn("text-stat-sm", tone.text)}>{status.replace(/_/g, " ")}</p>
      <p className="text-caption text-neutral-500">{detail}</p>
    </Card>
  );
}
