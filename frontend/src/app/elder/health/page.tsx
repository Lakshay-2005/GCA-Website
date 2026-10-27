"use client";

import { useCallback } from "react";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { TelemetryApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { TelemetryCard } from "@/components/domain/TelemetryCard";
import type { LatestVitals } from "@/types/api";

/** docs/13 §10 Elder Health — simple status before detail; only current-MVP hardware fields. */
export default function ElderHealthPage() {
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  if (elderLoading || !elderId) return <p className="text-elder-body text-neutral-500">Loading…</p>;
  return <ElderHealthContent elderId={elderId} />;
}

function ElderHealthContent({ elderId }: { elderId: string }) {
  const { data, isLoading, error, reload } = useFetch<LatestVitals>(() => TelemetryApi.latest(elderId), [elderId]);
  useRealtimeEvent("telemetry.updated", useCallback(() => reload(), [reload]));

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <h1 className="text-elder-heading text-neutral-900">My Health</h1>
      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        emptyTitle="No telemetry available"
        emptyDescription="The wearable has not sent recent data."
      >
        {(vitals) => <TelemetryCard vitals={vitals} elderFriendly />}
      </AsyncView>
      <p className="text-secondary text-neutral-500">
        This shows near-real-time information from your wearable, updated approximately every 20 seconds.
      </p>
    </div>
  );
}
