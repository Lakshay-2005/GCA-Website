"use client";

import { useCallback } from "react";
import { Radio, Table2 } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { TelemetryApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { ChartContainer } from "@/components/ui/ChartContainer";
import { DetectorCard } from "@/components/domain/DetectorCard";
import { BaselineCard } from "@/components/domain/BaselineCard";
import { TelemetryCard } from "@/components/domain/TelemetryCard";
import { dayTime } from "@/lib/labels";
import { timeAgo } from "@/lib/utils";
import type { LatestVitals } from "@/types/api";

interface Reading {
  id: string;
  heartRate: number | null;
  spo2: number | null;
  wifiRssi: number | null;
  fallStatus: boolean;
  recordedAt: string;
  simulated: boolean;
}

interface SourceStatus {
  sourceStatus: string;
  lastPollStatus?: string | null;
  lastPolledAt?: string | null;
  telemetryMode: string;
  deviceId: string | null;
}

/** Caregiver monitoring: latest reading, the telemetry source's health, a trend of stored readings and the raw list. */
export default function CaregiverElderMonitoringPage({ params }: { params: { elderId: string } }) {
  const { elderId } = params;
  const latest = useFetch<LatestVitals>(() => TelemetryApi.latest(elderId), [elderId]);
  const status = useFetch<SourceStatus>(() => TelemetryApi.status(elderId) as Promise<{ data: SourceStatus }>, [elderId]);
  const history = useFetch<Reading[]>(() => TelemetryApi.history(elderId, { limit: 60 }) as Promise<{ data: Reading[] }>, [elderId]);
  const refresh = useCallback(() => {
    latest.reload();
    status.reload();
    history.reload();
  }, [latest, status, history]);
  useRealtimeEvent("telemetry.updated", refresh);

  const ordered = [...(history.data ?? [])].reverse();
  const anySimulated = ordered.some((r) => r.simulated);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader back={{ href: `/caregiver/elders/${elderId}`, label: "Elder" }} title="Monitoring" description="Readings arrive about every 20 seconds when the wearable is online. Informational only — not a diagnosis." />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <AsyncView data={latest.data} isLoading={latest.isLoading} error={latest.error} onRetry={latest.reload} emptyTitle="No wearable assigned">
          {(v) => <TelemetryCard vitals={v} />}
        </AsyncView>

        <Card>
          <CardHeader title="Telemetry source" icon={Radio} />
          {status.data ? (
            <dl className="grid grid-cols-1 gap-2 text-secondary sm:grid-cols-2">
              <div>
                <dt className="text-neutral-600">Mode</dt>
                <dd className="font-medium text-neutral-900">{status.data.telemetryMode === "mock" ? "Mock (simulated data)" : "ThingSpeak"}</dd>
              </div>
              <div>
                <dt className="text-neutral-600">Source</dt>
                <dd className="font-medium text-neutral-900">{status.data.sourceStatus === "CONFIGURED" ? "Configured" : "Not configured"}</dd>
              </div>
              <div>
                <dt className="text-neutral-600">Last poll</dt>
                <dd className="font-medium text-neutral-900">
                  {status.data.lastPolledAt ? timeAgo(status.data.lastPolledAt) : "never"}
                  {status.data.lastPollStatus && ` · ${status.data.lastPollStatus.replace(/_/g, " ").toLowerCase()}`}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-secondary text-neutral-500">{status.error ?? "Loading…"}</p>
          )}
        </Card>
      </div>

      <BaselineCard elderId={elderId} />
      <DetectorCard elderId={elderId} />

      {ordered.length > 1 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <ChartContainer title="Heart rate (last readings)" points={ordered.map((r) => ({ timestamp: r.recordedAt, value: r.heartRate }))} unit=" BPM" />
          <ChartContainer title="SpO₂ (last readings)" points={ordered.map((r) => ({ timestamp: r.recordedAt, value: r.spo2 }))} unit="%" color="#0284C7" />
        </div>
      )}
      {anySimulated && <p className="-mt-2 text-caption text-info">These readings include SIMULATED data from development mode.</p>}

      <Card padding="none">
        <div className="px-5 pt-4">
          <CardHeader title="Recent readings" icon={Table2} />
        </div>
        {!history.data ? (
          <p className="px-5 pb-5 text-secondary text-neutral-500">{history.error ?? "Loading…"}</p>
        ) : history.data.length === 0 ? (
          <p className="px-5 pb-5 text-secondary text-neutral-600">No readings stored yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-secondary">
              <caption className="sr-only">Most recent stored wearable readings</caption>
              <thead className="border-y border-neutral-200 bg-neutral-50 text-neutral-600">
                <tr>
                  <th scope="col" className="px-5 py-2 font-semibold">Time</th>
                  <th scope="col" className="px-5 py-2 font-semibold">Heart rate</th>
                  <th scope="col" className="px-5 py-2 font-semibold">SpO₂</th>
                  <th scope="col" className="px-5 py-2 font-semibold">Wi-Fi</th>
                  <th scope="col" className="px-5 py-2 font-semibold">Fall flag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/70 text-neutral-900">
                {history.data.slice(0, 30).map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-2">
                      {dayTime(r.recordedAt)}
                      {r.simulated && <span className="ml-1 text-caption text-info">simulated</span>}
                    </td>
                    <td className="px-5 py-2">{r.heartRate ?? <span className="text-neutral-500">n/a</span>}</td>
                    <td className="px-5 py-2">{r.spo2 !== null ? `${r.spo2}%` : <span className="text-neutral-500">n/a</span>}</td>
                    <td className="px-5 py-2">{r.wifiRssi !== null ? `${r.wifiRssi} dBm` : "—"}</td>
                    <td className="px-5 py-2">{r.fallStatus ? <span className="font-semibold text-emergency">raised</span> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
