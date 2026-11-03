import { Clock, Pill } from "lucide-react";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { DoseList } from "./DoseList";
import { DOSE_STATUS_META } from "@/lib/severity";
import type { Medication } from "@/types/api";

/** One medicine: name and dosage, its daily schedule as times, and the next day's doses. */
export function MedicationCard({ medication, onConfirm }: { medication: Medication; onConfirm?: (doseId?: string) => void }) {
  const nextDose = medication.doses.find((d) => d.status === "UPCOMING" || d.status === "DUE");

  return (
    <Card>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary">
            <Pill className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-[17px] font-semibold text-neutral-900">{medication.name}</h3>
            <p className="text-[14px] text-neutral-500">{medication.dosage}</p>
          </div>
        </div>
        {nextDose && (
          <Badge icon={DOSE_STATUS_META[nextDose.status].icon} label={DOSE_STATUS_META[nextDose.status].label} className={DOSE_STATUS_META[nextDose.status].badgeClass} />
        )}
      </div>

      {medication.scheduleTimes.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Clock className="h-4 w-4 text-neutral-400" strokeWidth={1.75} aria-hidden="true" />
          {[...medication.scheduleTimes].sort().map((t) => (
            <span key={t} className="tabular rounded-md border border-neutral-200 px-2 py-0.5 font-mono text-[12px] text-neutral-700">
              {t}
            </span>
          ))}
          <span className="text-[12px] text-neutral-500">every day</span>
        </div>
      )}
      {medication.instructions && <p className="mb-4 text-[13px] text-neutral-500">{medication.instructions}</p>}

      {medication.doses.length === 0 ? (
        <p className="text-[14px] text-neutral-500">No doses in the next day</p>
      ) : (
        <DoseList doses={medication.doses} onConfirm={onConfirm ? async (d) => onConfirm(d.id) : undefined} />
      )}
    </Card>
  );
}
