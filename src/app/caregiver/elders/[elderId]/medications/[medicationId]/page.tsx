"use client";

import Link from "next/link";
import { ArrowLeft, History, Pill } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { MedicationApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader, Stat } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { DOSE_STATUS_META } from "@/lib/severity";
import { formatDateTime } from "@/lib/utils";
import type { MedicationHistory } from "@/types/api";

/** docs/13 §22 — per-medication dose history and adherence summary (not just the next-4-doses card view). */
export default function MedicationHistoryPage({ params }: { params: { elderId: string; medicationId: string } }) {
  const { elderId, medicationId } = params;
  const { data, isLoading, error, reload } = useFetch<MedicationHistory>(() => MedicationApi.history(medicationId), [medicationId]);

  return (
    <div className="flex flex-col gap-5">
      <Link
        href={`/caregiver/elders/${elderId}/medications`}
        className="inline-flex w-fit items-center gap-1.5 text-secondary font-medium text-neutral-600 hover:text-neutral-900"
      >
        <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        Back to Medication
      </Link>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload}>
        {({ medication, doses, adherence }) => (
          <>
            <h1 className="text-page-heading text-neutral-900">{medication.name}</h1>

            <Card>
              <CardHeader title="Adherence Summary" icon={History} subtitle={medication.dosage} />
              {adherence.totalDoses === 0 ? (
                <p className="text-secondary text-neutral-500">Not enough dose history yet to calculate adherence.</p>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Stat value={`${adherence.adherenceRate}%`} label="Adherence rate" />
                  <Stat value={adherence.taken} label="Taken" />
                  <Stat value={adherence.delayed} label="Delayed" />
                  <Stat value={adherence.missed} label="Missed" />
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Dose History" icon={Pill} />
              {doses.length === 0 ? (
                <p className="text-secondary text-neutral-500">No doses recorded yet.</p>
              ) : (
                <Table
                  rowKey={(d) => d.id}
                  rows={doses}
                  columns={[
                    { key: "scheduledFor", header: "Scheduled For", render: (d) => formatDateTime(d.scheduledFor) },
                    {
                      key: "status",
                      header: "Status",
                      render: (d) => {
                        const meta = DOSE_STATUS_META[d.status];
                        return <Badge icon={meta.icon} label={meta.label} className={meta.badgeClass} />;
                      },
                    },
                    { key: "confirmedAt", header: "Confirmed At", render: (d) => (d.confirmedAt ? formatDateTime(d.confirmedAt) : "—") },
                  ]}
                />
              )}
            </Card>
          </>
        )}
      </AsyncView>
    </div>
  );
}
