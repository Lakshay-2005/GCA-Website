"use client";

import { useState } from "react";
import { Pill, Plus, Trash2 } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { MedicationApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { MedicationCard } from "@/components/domain/MedicationCard";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { IconButton } from "@/components/ui/IconButton";
import { useToast } from "@/components/ui/Toast";
import type { Medication } from "@/types/api";

/** docs/13 §22 Caregiver Medication Management. */
export default function CaregiverMedicationsPage({ params }: { params: { elderId: string } }) {
  const { elderId } = params;
  const { data, isLoading, error, reload } = useFetch<Medication[]>(() => MedicationApi.list(elderId), [elderId]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { showToast } = useToast();

  async function handleRemove(medicationId: string) {
    try {
      await MedicationApi.remove(medicationId);
      showToast("Medication removed.", "success");
      reload();
    } catch {
      showToast("Could not remove medication.", "error");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="text-page-heading text-neutral-900">Medication</h1>
        <Button variant="primary" onClick={() => setIsModalOpen(true)}>
          <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
          Add Medication
        </Button>
      </div>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No medications yet"
        emptyDescription="Add a medication to start tracking adherence."
        emptyIcon={Pill}
      >
        {(medications) => (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {medications.map((m) => (
              <div key={m.id} className="relative">
                <MedicationCard medication={m} />
                <div className="absolute right-4 top-4">
                  <IconButton label="Remove medication" icon={<Trash2 className="h-4 w-4" strokeWidth={2} />} variant="emergency" onClick={() => handleRemove(m.id)} />
                </div>
              </div>
            ))}
          </div>
        )}
      </AsyncView>

      <AddMedicationModal elderId={elderId} isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onCreated={reload} />
    </div>
  );
}

function AddMedicationModal({ elderId, isOpen, onClose, onCreated }: { elderId: string; isOpen: boolean; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ name: "", dosage: "", instructions: "", scheduleTimes: "08:00" });
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    setError(null);
    setIsSubmitting(true);
    try {
      const scheduleTimes = form.scheduleTimes.split(",").map((t) => t.trim()).filter(Boolean);
      await MedicationApi.create(elderId, { name: form.name, dosage: form.dosage, instructions: form.instructions || undefined, scheduleTimes });
      onCreated();
      onClose();
      setForm({ name: "", dosage: "", instructions: "", scheduleTimes: "08:00" });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not add this medication.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Medication"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={isSubmitting}>
            Add
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Name" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        <Input label="Dosage" required value={form.dosage} onChange={(e) => setForm((f) => ({ ...f, dosage: e.target.value }))} />
        <Input label="Instructions (optional)" value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} />
        <Input
          label="Schedule Times"
          hint="24-hour format, comma-separated, e.g. 08:00, 20:00"
          required
          value={form.scheduleTimes}
          onChange={(e) => setForm((f) => ({ ...f, scheduleTimes: e.target.value }))}
        />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}
