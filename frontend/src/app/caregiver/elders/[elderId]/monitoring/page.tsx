"use client";

import { useCallback } from "react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { TelemetryApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { TelemetryCard } from "@/components/domain/TelemetryCard";
import type { LatestVitals } from "@/types/api";

/** docs/13 §18 Caregiver Monitoring — near-real-time telemetry with explicit freshness. */
export default function CaregiverMonitoringPage({ params }: { params: { elderId: string } }) {
  const { elderId } = params;
  const { data, isLoading, error, reload } = useFetch<LatestVitals>(() => TelemetryApi.latest(elderId), [elderId]);
  useRealtimeEvent("telemetry.updated", useCallback(() => reload(), [reload]));

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Monitoring</h1>
      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        emptyTitle="No telemetry available"
        emptyDescription="The wearable has not sent recent data."
      >
        {(vitals) => <TelemetryCard vitals={vitals} />}
      </AsyncView>
      <p className="text-secondary text-neutral-500">
        The current wearable prototype uploads heart rate, SpO₂, fall status, and Wi-Fi signal approximately every 20 seconds. This is near-real-time telemetry, not continuous streaming.
      </p>
    </div>
  );
}
