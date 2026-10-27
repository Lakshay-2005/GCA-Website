"use client";

import { useEffect, useMemo, useState } from "react";
import { FileText, RefreshCw } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { ElderApi, ReportApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Spinner } from "@/components/ui/Spinner";
import { ReportBody, REPORT_LABEL } from "@/components/domain/ReportBody";
import { formatDateTime } from "@/lib/utils";
import type { ElderSummary, ReportRecord, ReportSummary, ReportType } from "@/types/api";

const PERIODS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

/**
 * Reports: listing shows what has actually been generated; generating is an
 * explicit action. Available types come from the backend's permission check,
 * so trusted contacts only ever see the categories the elder shared.
 */
export function ReportsWorkspace({ initialElderId = "", audience }: { initialElderId?: string; audience: "caregiver" | "contact" }) {
  const { data: elders } = useFetch<ElderSummary[]>(() => ElderApi.list(), []);
  const [elderId, setElderId] = useState(initialElderId);
  useEffect(() => {
    if (!elderId && elders?.length === 1) setElderId(elders[0]!.id);
  }, [elders, elderId]);

  const list = useFetch<{ items: ReportSummary[]; availableTypes: ReportType[] }>(
    () =>
      elderId
        ? ReportApi.listForElder(elderId, { limit: 50 }).then((r) => ({ data: { items: r.data, availableTypes: r.meta?.availableTypes ?? [] } }))
        : Promise.resolve({ data: { items: [], availableTypes: [] } }),
    [elderId],
  );

  const [type, setType] = useState<ReportType | "">("");
  const [days, setDays] = useState("7");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [opened, setOpened] = useState<ReportRecord | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  const available = useMemo(() => list.data?.availableTypes ?? [], [list.data]);
  useEffect(() => {
    if (available.length && (!type || !available.includes(type))) setType(available[0]!);
  }, [available, type]);

  async function generate() {
    if (!elderId || !type) return;
    setGenerating(true);
    setGenError(null);
    try {
      const to = new Date();
      const from = new Date(to.getTime() - Number(days) * 24 * 3600_000);
      const { data } = await ReportApi.generate(elderId, { type, from: from.toISOString(), to: to.toISOString() });
      setOpened(data);
      setOpenId(data.id);
      list.reload();
    } catch (err) {
      setGenError(err instanceof ApiClientError ? err.message : "Could not generate the report.");
    } finally {
      setGenerating(false);
    }
  }

  async function open(id: string) {
    setOpenId(id);
    setOpened(null);
    setOpenError(null);
    try {
      setOpened((await ReportApi.get(id)).data);
    } catch (err) {
      setOpenError(err instanceof ApiClientError ? err.message : "Could not open the report.");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Reports</h1>

      <div className="grid grid-cols-1 gap-3 sm:max-w-sm">
        <Select
          label="Elder"
          value={elderId}
          onChange={(e) => {
            setElderId(e.target.value);
            setOpened(null);
            setOpenId(null);
          }}
          options={[{ value: "", label: "Select an elder" }, ...(elders?.map((e) => ({ value: e.id, label: e.name })) ?? [])]}
        />
      </div>

      {!elderId ? (
        <p className="text-body text-neutral-500">Select an elder to view reports.</p>
      ) : (
        <AsyncView data={list.data} isLoading={list.isLoading} error={list.error} onRetry={list.reload}>
          {({ items, availableTypes }) => (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
              <div className="flex flex-col gap-4">
                <Card>
                  <CardHeader title="Generate a report" icon={RefreshCw} subtitle="Uses data stored up to now." />
                  {availableTypes.length === 0 ? (
                    <p className="text-secondary text-neutral-600">
                      {audience === "contact" ? "The elder has not shared any report categories with you." : "No report types are available."}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <Select
                        label="Report"
                        value={type}
                        onChange={(e) => setType(e.target.value as ReportType)}
                        options={availableTypes.map((t) => ({ value: t, label: REPORT_LABEL[t] ?? t }))}
                      />
                      <Select label="Period" value={days} onChange={(e) => setDays(e.target.value)} options={PERIODS} />
                      <Button onClick={() => void generate()} isLoading={generating} disabled={!type}>
                        Generate
                      </Button>
                      {genError && (
                        <p role="alert" className="text-secondary text-emergency">
                          {genError}
                        </p>
                      )}
                    </div>
                  )}
                </Card>

                <Card padding="none">
                  <div className="px-5 pb-2 pt-4">
                    <h2 className="text-card-heading text-neutral-900">Generated reports</h2>
                  </div>
                  {items.length === 0 ? (
                    <p className="px-5 pb-5 text-secondary text-neutral-500">No reports have been generated yet.</p>
                  ) : (
                    <ul className="divide-y divide-neutral-100">
                      {items.map((r) => (
                        <li key={r.id}>
                          <button
                            onClick={() => void open(r.id)}
                            aria-current={openId === r.id ? "true" : undefined}
                            className="flex w-full flex-col items-start gap-0.5 px-5 py-3 text-left transition-colors hover:bg-neutral-50 aria-[current=true]:bg-primary-light/50"
                          >
                            <span className="text-secondary font-semibold text-neutral-900">{REPORT_LABEL[r.type] ?? r.type}</span>
                            <span className="text-caption text-neutral-500">
                              {formatDateTime(r.periodStart)} – {formatDateTime(r.periodEnd)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>

              <div>
                {openError ? (
                  <ErrorState description={openError} />
                ) : opened ? (
                  <ReportBody report={opened} />
                ) : openId ? (
                  <div className="flex justify-center py-10">
                    <Spinner size="lg" className="text-primary" />
                  </div>
                ) : (
                  <Card className="flex flex-col items-center gap-2 py-10 text-center">
                    <FileText className="h-6 w-6 text-neutral-400" aria-hidden="true" />
                    <p className="text-secondary text-neutral-600">Select or generate a report to view it here.</p>
                  </Card>
                )}
              </div>
            </div>
          )}
        </AsyncView>
      )}
    </div>
  );
}
