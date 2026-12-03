"use client";

import { useCallback } from "react";
import { History } from "lucide-react";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { TelemetryApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Spinner } from "@/components/ui/Spinner";
import { TelemetryCard } from "@/components/domain/TelemetryCard";
import { dayTime } from "@/lib/labels";
import type { LatestVitals } from "@/types/api";

interface Reading {
  id: string;
  heartRate: number | null;
  spo2: number | null;
  recordedAt: string;
  simulated: boolean;
}

/** Elder health: the latest reading with its freshness, then the most recent readings as a plain list. */
export default function ElderHealthPage() {
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  if (elderLoading || !elderId) {
    return (
      <div className="flex justify-center py-16" role="status" aria-label="Loading">
        <Spinner size="lg" className="text-primary" />
      </div>
    );
  }
  return <ElderHealthContent elderId={elderId} />;
}

function ElderHealthContent({ elderId }: { elderId: string }) {
  const latest = useFetch<LatestVitals>(() => TelemetryApi.latest(elderId), [elderId]);
  const history = useFetch<Reading[]>(() => TelemetryApi.history(elderId, { limit: 12 }) as Promise<{ data: Reading[] }>, [elderId]);
  const refresh = useCallback(() => {
    latest.reload();
    history.reload();
  }, [latest, history]);
  useRealtimeEvent("telemetry.updated", refresh);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader art="wristband" title="My health" description="Readings from your wearable. They are for information only, not a medical diagnosis." size="elder" />
      <AsyncView
        data={latest.data}
        isLoading={latest.isLoading}
        error={latest.error}
        onRetry={latest.reload}
        emptyTitle="No wearable linked"
        emptyDescription="Ask your caregiver to set one up."
      >
        {(vitals) => <TelemetryCard vitals={vitals} elderFriendly />}
      </AsyncView>

      <Card>
        <CardHeader title="Recent readings" icon={History} />
        {!history.data ? (
          <p className="text-body text-neutral-600">{history.error ?? "Loading…"}</p>
        ) : history.data.length === 0 ? (
          <p className="text-body text-neutral-600">No readings have been received yet.</p>
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">Most recent wearable readings</caption>
            <thead>
              <tr className="border-b border-neutral-200 text-secondary text-neutral-600">
                <th scope="col" className="py-2 font-medium">
                  Time
                </th>
                <th scope="col" className="py-2 font-medium">
                  Heart rate
                </th>
                <th scope="col" className="py-2 font-medium">
                  SpO₂
                </th>
              </tr>
            </thead>
            <tbody>
              {history.data.map((r) => (
                <tr key={r.id} className="border-b border-neutral-100 text-body text-neutral-900 last:border-0">
                  <td className="py-2">
                    {dayTime(r.recordedAt)}
                    {r.simulated && <span className="ml-1 text-caption text-info">(simulated)</span>}
                  </td>
                  <td className="py-2">{r.heartRate !== null ? `${r.heartRate} BPM` : <span className="text-neutral-500">n/a</span>}</td>
                  <td className="py-2">{r.spo2 !== null ? `${r.spo2}%` : <span className="text-neutral-500">n/a</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
