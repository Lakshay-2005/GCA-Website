"use client";

import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { AlertCard } from "@/components/domain/AlertCard";
import { Select } from "@/components/ui/Select";
import type { Alert } from "@/types/api";

/** docs/13 §19 Caregiver Alerts — filterable by status/severity/elder. */
export default function CaregiverAlertsPage() {
  const searchParams = useSearchParams();
  const elderId = searchParams.get("elderId") ?? undefined;
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState(searchParams.get("severity") ?? "");

  const { data, isLoading, error, reload } = useFetch<Alert[]>(
    () => AlertApi.list({ elderId, status: status || undefined, severity: severity || undefined, page: 1, limit: 50 }),
    [elderId, status, severity],
  );

  useRealtimeEvent("alert.created", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.updated", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.escalated", useCallback(() => reload(), [reload]));

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Alerts</h1>

      <div className="flex flex-wrap gap-3">
        <Select
          label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[
            { value: "", label: "All" },
            { value: "NOTIFIED", label: "Active" },
            { value: "ACKNOWLEDGED", label: "Acknowledged" },
            { value: "RESOLVED", label: "Resolved" },
            { value: "FALSE_POSITIVE", label: "False Positive" },
          ]}
        />
        <Select
          label="Severity"
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          options={[
            { value: "", label: "All" },
            { value: "EMERGENCY", label: "Emergency" },
            { value: "CRITICAL", label: "Critical" },
            { value: "WARNING", label: "Warning" },
            { value: "INFORMATIONAL", label: "Informational" },
          ]}
        />
      </div>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No active alerts"
        emptyDescription="All assigned elders are currently clear."
        emptyIcon={ShieldCheck}
      >
        {(alerts) => (
          <div className="flex flex-col gap-3">
            {alerts.map((alert) => (
              <AlertCard key={alert.id} alert={alert} href={`/caregiver/alerts/${alert.id}`} />
            ))}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
