"use client";

import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Inbox } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { AlertQueue } from "@/components/domain/AlertQueue";
import { cn } from "@/lib/utils";
import type { Alert } from "@/types/api";

const VIEWS = [
  { value: "open", label: "Open" },
  { value: "all", label: "All" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "FALSE_POSITIVE", label: "False alarms" },
] as const;

/** Alert inbox: open alerts first, prioritised, with inline acknowledge; history via the view switcher. */
export default function CaregiverAlertsPage() {
  const searchParams = useSearchParams();
  const elderId = searchParams.get("elderId") ?? undefined;
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("open");
  const [severity, setSeverity] = useState(searchParams.get("severity") ?? "");

  const { data, isLoading, error, reload } = useFetch<Alert[]>(
    () =>
      AlertApi.list({
        elderId,
        open: view === "open" ? true : undefined,
        status: view !== "open" && view !== "all" ? view : undefined,
        severity: severity || undefined,
        page: 1,
        limit: 100,
      }),
    [elderId, view, severity],
  );
  const refresh = useCallback(() => reload(), [reload]);
  useRealtimeEvent("alert.created", refresh);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.escalated", refresh);
  useRealtimeEvent("alert.resolved", refresh);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Alerts" description="Open alerts are sorted by severity, then most recent." />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div role="tablist" aria-label="Alert view" className="inline-flex w-full rounded-md border border-neutral-200 bg-surface p-1 sm:w-auto">
          {VIEWS.map((v) => (
            <button
              key={v.value}
              role="tab"
              aria-selected={view === v.value}
              onClick={() => setView(v.value)}
              className={cn(
                "min-h-touch flex-1 rounded-sm px-3 text-secondary font-semibold transition-colors sm:flex-none",
                view === v.value ? "bg-primary text-white" : "text-neutral-600 hover:text-neutral-900",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="sm:w-56">
          <Select
            label="Severity"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            options={[
              { value: "", label: "All severities" },
              { value: "EMERGENCY", label: "Emergency" },
              { value: "CRITICAL", label: "Critical" },
              { value: "WARNING", label: "Warning" },
              { value: "INFORMATIONAL", label: "Informational" },
            ]}
          />
        </div>
      </div>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle={view === "open" ? "No open alerts" : "No alerts match"}
        emptyDescription={view === "open" ? "New alerts appear here in real time." : "Try a different view or severity."}
        emptyIcon={Inbox} emptyIllustration="plant"
      >
        {(items) => (
          <Card padding="none" className="overflow-hidden">
            <AlertQueue alerts={items} hrefBase="/caregiver/alerts" onChanged={reload} />
          </Card>
        )}
      </AsyncView>
    </div>
  );
}
