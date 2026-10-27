"use client";

import { useCallback } from "react";
import { Pill } from "lucide-react";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { MedicationApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Spinner } from "@/components/ui/Spinner";
import { DoseList, type DoseRow } from "@/components/domain/DoseList";
import { useToast } from "@/components/ui/Toast";
import type { Medication } from "@/types/api";

function scheduleText(times: string[]): string {
  const fmt = times.map((t) => {
    const [h, m] = t.split(":").map(Number);
    const d = new Date();
    d.setHours(h ?? 0, m ?? 0, 0, 0);
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  });
  return `Every day at ${fmt.join(", ")}`;
}

/** Elder medicine: each medicine with its schedule, today's/tomorrow's doses and a real "I took it" action. */
export default function ElderMedicationsPage() {
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  if (elderLoading || !elderId) {
    return (
      <div className="flex justify-center py-16" role="status" aria-label="Loading">
        <Spinner size="lg" className="text-primary" />
      </div>
    );
  }
  return <ElderMedicationsContent elderId={elderId} />;
}

function ElderMedicationsContent({ elderId }: { elderId: string }) {
  const { data, isLoading, error, reload } = useFetch<Medication[]>(() => MedicationApi.list(elderId), [elderId]);
  useRealtimeEvent("medication.updated", useCallback(() => reload(), [reload]));
  const { showToast } = useToast();

  async function confirm(dose: DoseRow) {
    try {
      await MedicationApi.confirm(dose.medicationId, dose.id);
      showToast("Recorded as taken.", "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not record it. Please try again.", "error");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <PageHeader title="My medicine" description="Tap “I took it” after taking a dose. Your caregiver sees what you record." size="elder" />
      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No medicine scheduled"
        emptyDescription="Your caregiver has not added any medicine yet."
        emptyIcon={Pill}
      >
        {(medications) => (
          <div className="flex flex-col gap-4">
            {medications.map((m) => (
              <Card key={m.id}>
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-primary-light text-primary">
                    <Pill className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-elder-body font-bold text-neutral-900">
                      {m.name} <span className="font-normal text-neutral-600">· {m.dosage}</span>
                    </h2>
                    <p className="text-body text-neutral-700">{scheduleText(m.scheduleTimes)}</p>
                    {m.instructions && <p className="text-body text-neutral-600">{m.instructions}</p>}
                  </div>
                </div>
                <div className="mt-3 border-t border-neutral-100 pt-1">
                  {m.doses.length === 0 ? (
                    <p className="py-3 text-body text-neutral-600">No doses scheduled in the next day.</p>
                  ) : (
                    <DoseList doses={m.doses.map((d) => ({ ...d, medicationName: m.name, dosage: m.dosage }))} onConfirm={confirm} large />
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
