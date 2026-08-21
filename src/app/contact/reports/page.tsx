"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { ElderApi, ReportApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Select } from "@/components/ui/Select";
import { Card, CardHeader } from "@/components/ui/Card";
import type { ElderSummary, ReportRecord } from "@/types/api";

const REPORT_LABEL: Record<string, string> = {
  ALERT_HISTORY: "Alert History",
  FALL_EVENT_HISTORY: "Fall Event History",
  DEVICE_CONNECTIVITY: "Device Connectivity",
  HEART_RATE_TREND: "Heart Rate Trend",
  SPO2_TREND: "SpO₂ Trend",
  MEDICATION_ADHERENCE: "Medication Adherence",
};

/** docs/13 §29 Trusted Contact Reports — authorized summaries only, per the elder's consent settings. */
export default function ContactReportsPage() {
  const { data: elders } = useFetch<ElderSummary[]>(() => ElderApi.list(), []);
  const [elderId, setElderId] = useState("");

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
        <p className="text-body text-neutral-500">Select an elder to view authorized reports.</p>
      ) : (
        <AsyncView
          data={reports}
          isLoading={isLoading}
          error={error}
          onRetry={reload}
          isEmpty={(items) => items.length === 0}
          emptyTitle="No reports available"
          emptyDescription="This elder has not shared additional report categories with you."
          emptyIcon={FileText}
        >
          {(items) => (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {items.map((report) => (
                <Card key={report.id}>
                  <CardHeader title={REPORT_LABEL[report.type] ?? report.type} icon={FileText} />
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-caption text-neutral-600">{JSON.stringify(report.data, null, 2)}</pre>
                </Card>
              ))}
            </div>
          )}
        </AsyncView>
      )}
    </div>
  );
}
