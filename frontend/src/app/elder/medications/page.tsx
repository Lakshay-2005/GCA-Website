"use client";

import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { MedicationApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { MedicationCard } from "@/components/domain/MedicationCard";
import { useToast } from "@/components/ui/Toast";
import type { Medication } from "@/types/api";

/** docs/13 §11 Elder Medication. */
export default function ElderMedicationsPage() {
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  if (elderLoading || !elderId) return <p className="text-elder-body text-neutral-500">Loading…</p>;
  return <ElderMedicationsContent elderId={elderId} />;
}

function ElderMedicationsContent({ elderId }: { elderId: string }) {
  const { data, isLoading, error, reload } = useFetch<Medication[]>(() => MedicationApi.list(elderId), [elderId]);
  const { showToast } = useToast();

  async function handleConfirm(medicationId: string, doseId?: string) {
    try {
      await MedicationApi.confirm(medicationId, doseId);
      showToast("Marked as taken.", "success");
      reload();
    } catch {
      showToast("Could not confirm medicine. Please try again.", "error");
    }
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <h1 className="text-elder-heading text-neutral-900">My Medicine</h1>
      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No medicine scheduled"
        emptyDescription="Your caregiver has not added any medications yet."
      >
        {(medications) => (
          <div className="flex flex-col gap-4">
            {medications.map((m) => (
              <MedicationCard key={m.id} medication={m} onConfirm={(doseId) => handleConfirm(m.id, doseId)} />
            ))}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
