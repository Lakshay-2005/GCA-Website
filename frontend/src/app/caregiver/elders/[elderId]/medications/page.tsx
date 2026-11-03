"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Ban,
  CheckCircle2,
  History,
  Pencil,
  Pill,
  Plus,
  Trash2,
} from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { MedicationApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { MedicationCard } from "@/components/domain/MedicationCard";
import { MedicationCalendar } from "@/components/domain/MedicationCalendar";
import { ScheduleTimesInput } from "@/components/domain/ScheduleTimesInput";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { IconButton } from "@/components/ui/IconButton";
import { Checkbox } from "@/components/ui/Checkbox";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import type { Medication } from "@/types/api";

/** docs/13 §22 Caregiver Medication Management — add/edit/delete/enable-disable/schedule + adherence. */
export default function CaregiverMedicationsPage({
  params,
}: {
  params: { elderId: string };
}) {
  const { elderId } = params;
  const [showInactive, setShowInactive] = useState(false);
  const { data, isLoading, error, reload } = useFetch<Medication[]>(
    () => MedicationApi.list(elderId, { includeInactive: showInactive }),
    [elderId, showInactive],
  );
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Medication | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Medication | null>(null);
  const { showToast } = useToast();

  async function toggleActive(medication: Medication) {
    try {
      await MedicationApi.update(medication.id, {
        isActive: !medication.isActive,
      });
      showToast(
        medication.isActive ? "Medication disabled." : "Medication enabled.",
        "success",
      );
      reload();
    } catch (err) {
      showToast(
        err instanceof ApiClientError
          ? err.message
          : "Could not update this medication.",
        "error",
      );
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="text-page-heading text-neutral-900">Medication</h1>
        <Button variant="primary" onClick={() => setIsAddOpen(true)}>
          <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
          Add medication
        </Button>
      </div>

      <Checkbox
        label="Show disabled medications"
        checked={showInactive}
        onChange={(e) => setShowInactive(e.target.checked)}
      />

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
          <div className="flex flex-col gap-6">
            <MedicationCalendar medications={medications} />
            <h2 className="text-[17px] font-semibold text-neutral-900">
              All medicines
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {medications.map((m) => (
                <div key={m.id} className="relative flex flex-col gap-2">
                  {!m.isActive && (
                    <Badge
                      label="Disabled"
                      className="absolute left-4 top-4 z-10 bg-neutral-200 text-neutral-600"
                    />
                  )}
                  <MedicationCard medication={m} />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/caregiver/elders/${elderId}/medications/${m.id}`}
                      className="inline-flex items-center gap-1.5 text-secondary font-medium text-primary hover:underline"
                    >
                      <History
                        className="h-4 w-4"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      History &amp; adherence
                    </Link>
                    <div className="flex items-center gap-1">
                      <IconButton
                        label="Edit medication"
                        icon={<Pencil className="h-4 w-4" strokeWidth={2} />}
                        onClick={() => setEditTarget(m)}
                      />
                      <IconButton
                        label={
                          m.isActive
                            ? "Disable medication"
                            : "Enable medication"
                        }
                        icon={
                          m.isActive ? (
                            <Ban className="h-4 w-4" strokeWidth={2} />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
                          )
                        }
                        onClick={() => toggleActive(m)}
                      />
                      <IconButton
                        label="Delete medication"
                        icon={<Trash2 className="h-4 w-4" strokeWidth={2} />}
                        variant="emergency"
                        onClick={() => setRemoveTarget(m)}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </AsyncView>

      <AddMedicationModal
        elderId={elderId}
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onCreated={reload}
      />
      {editTarget && (
        <EditMedicationModal
          medication={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={reload}
        />
      )}
      {removeTarget && (
        <ConfirmDialog
          isOpen={Boolean(removeTarget)}
          onClose={() => setRemoveTarget(null)}
          title={`Delete ${removeTarget.name}?`}
          confirmLabel="Delete Medication"
          description="This medication will stop appearing in the elder's schedule and reminders. Its dose history is preserved for adherence reporting, but the medication itself will no longer be active — use Disable instead if you may want to resume it later."
          onConfirm={async () => {
            try {
              await MedicationApi.remove(removeTarget.id);
              showToast("Medication removed.", "success");
              reload();
            } catch (err) {
              showToast(
                err instanceof ApiClientError
                  ? err.message
                  : "Could not remove medication.",
                "error",
              );
              throw err;
            }
          }}
        />
      )}
    </div>
  );
}

function AddMedicationModal({
  elderId,
  isOpen,
  onClose,
  onCreated,
}: {
  elderId: string;
  isOpen: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [dosage, setDosage] = useState("");
  const [instructions, setInstructions] = useState("");
  const [scheduleTimes, setScheduleTimes] = useState<string[]>(["08:00"]);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function reset() {
    setName("");
    setDosage("");
    setInstructions("");
    setScheduleTimes(["08:00"]);
    setError(null);
  }

  async function handleSubmit() {
    if (scheduleTimes.length === 0) {
      setError("Add at least one time.");
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      await MedicationApi.create(elderId, {
        name,
        dosage,
        instructions: instructions || undefined,
        scheduleTimes,
      });
      onCreated();
      onClose();
      reset();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not add this medication.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        onClose();
        reset();
      }}
      title="Add Medication"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            isLoading={isSubmitting}
          >
            Add
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="Dosage"
          required
          value={dosage}
          onChange={(e) => setDosage(e.target.value)}
        />
        <Input
          label="Instructions (optional)"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
        <ScheduleTimesInput value={scheduleTimes} onChange={setScheduleTimes} />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}

function EditMedicationModal({
  medication,
  onClose,
  onSaved,
}: {
  medication: Medication;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(medication.name);
  const [dosage, setDosage] = useState(medication.dosage);
  const [instructions, setInstructions] = useState(
    medication.instructions ?? "",
  );
  const [scheduleTimes, setScheduleTimes] = useState<string[]>(
    medication.scheduleTimes,
  );
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    if (scheduleTimes.length === 0) {
      setError("Add at least one time.");
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      await MedicationApi.update(medication.id, {
        name,
        dosage,
        instructions: instructions || undefined,
        scheduleTimes,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not save these changes.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Edit ${medication.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            isLoading={isSubmitting}
          >
            Save Changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="Dosage"
          required
          value={dosage}
          onChange={(e) => setDosage(e.target.value)}
        />
        <Input
          label="Instructions (optional)"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
        <ScheduleTimesInput value={scheduleTimes} onChange={setScheduleTimes} />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}
