"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { FileText } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { ElderApi, ReportApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Select } from "@/components/ui/Select";
import { Card, CardHeader } from "@/components/ui/Card";
import { ChartContainer } from "@/components/ui/ChartContainer";
import type { ElderSummary, ReportRecord } from "@/types/api";

const REPORT_LABEL: Record<string, string> = {
  HEART_RATE_TREND: "Heart Rate Trend",
  SPO2_TREND: "SpO₂ Trend",
  FALL_EVENT_HISTORY: "Fall Event History",
  ALERT_HISTORY: "Alert History",
  MEDICATION_ADHERENCE: "Medication Adherence",
  DEVICE_CONNECTIVITY: "Device Connectivity",
};

/** docs/13 §26 Caregiver Reports. */
export default function CaregiverReportsPage() {
  const searchParams = useSearchParams();
  const { data: elders } = useFetch<ElderSummary[]>(() => ElderApi.list(), []);
  const [elderId, setElderId] = useState(searchParams.get("elderId") ?? "");

  const { data: reports, isLoading, error, reload } = useFetch<ReportRecord[]>(
    () => (elderId ? ReportApi.listForElder(elderId) : Promise.resolve({ data: [] })),
    [elderId],
  );

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Reports</h1>

      <Select
        label="Elder"
        value={elderId}
        onChange={(e) => setElderId(e.target.value)}
        options={[{ value: "", label: "Select an elder" }, ...(elders?.map((e) => ({ value: e.id, label: e.name })) ?? [])]}
      />

      {!elderId ? (
        <p className="text-body text-neutral-500">Select an elder to view reports.</p>
      ) : (
        <AsyncView data={reports} isLoading={isLoading} error={error} onRetry={reload} isEmpty={(items) => items.length === 0} emptyIcon={FileText}>
          {(items) => (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {items.map((report) => (
                <ReportCard key={report.id} report={report} />
              ))}
            </div>
          )}
        </AsyncView>
      )}
    </div>
  );
}

function ReportCard({ report }: { report: ReportRecord }) {
  const label = REPORT_LABEL[report.type] ?? report.type;

  if ((report.type === "HEART_RATE_TREND" || report.type === "SPO2_TREND") && Array.isArray(report.data.points)) {
    return <ChartContainer title={label} points={report.data.points as { timestamp: string; value: number | null }[]} unit={report.type === "HEART_RATE_TREND" ? " BPM" : "%"} />;
  }

  return (
    <Card>
      <CardHeader title={label} icon={FileText} />
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-caption text-neutral-600">{JSON.stringify(report.data, null, 2)}</pre>
    </Card>
  );
}
