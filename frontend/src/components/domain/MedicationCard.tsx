import { Pill } from "lucide-react";
import { Card, CardHeader } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { DOSE_STATUS_META } from "@/lib/severity";
import { formatTime } from "@/lib/utils";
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

      <div className="flex flex-col divide-y divide-neutral-100 rounded-md border border-neutral-100">
        {medication.doses.slice(0, 4).map((dose) => {
          const meta = DOSE_STATUS_META[dose.status];
          return (
            <div key={dose.id} className="flex items-center justify-between px-3 py-2">
              <span className="text-secondary font-medium text-neutral-700">{formatTime(dose.scheduledFor)}</span>
              <Badge icon={meta.icon} label={meta.label} className={meta.badgeClass} />
            </div>
          );
        })}
      </div>

      {nextDose && onConfirm && (
        <Button variant="primary" size="md" fullWidth className="mt-4" onClick={() => onConfirm(nextDose.id)}>
          Mark as Taken
        </Button>
      )}
    </Card>
  );
}
