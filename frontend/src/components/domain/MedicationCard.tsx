import { Pill } from "lucide-react";
import { Card, CardHeader } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { DoseList } from "./DoseList";
import { DOSE_STATUS_META } from "@/lib/severity";
import type { Medication } from "@/types/api";

export function MedicationCard({ medication, onConfirm }: { medication: Medication; onConfirm?: (doseId?: string) => void }) {
  const nextDose = medication.doses.find((d) => d.status === "UPCOMING" || d.status === "DUE");

  return (
    <Card>
      <CardHeader
        title={medication.name}
        icon={Pill}
        subtitle={medication.dosage}
        action={nextDose ? <Badge icon={DOSE_STATUS_META[nextDose.status].icon} label={DOSE_STATUS_META[nextDose.status].label} className={DOSE_STATUS_META[nextDose.status].badgeClass} /> : undefined}
      />
      {medication.instructions && <p className="-mt-2 mb-3.5 text-caption text-neutral-500">{medication.instructions}</p>}

      {medication.doses.length === 0 ? (
        <p className="text-secondary text-neutral-600">No doses in the next day.</p>
      ) : (
        <DoseList doses={medication.doses} onConfirm={onConfirm ? async (d) => onConfirm(d.id) : undefined} />
      )}
    </Card>
  );
}
