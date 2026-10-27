"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DOSE_STATUS_META } from "@/lib/severity";
import { dayTime } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { MedicationDose } from "@/types/api";

/** Same window as the backend: a dose can be confirmed from 15 minutes before its time. */
const CONFIRM_EARLY_MS = 15 * 60 * 1000;

export function canConfirmDose(dose: MedicationDose, now = Date.now()): boolean {
  return ["UPCOMING", "DUE", "MISSED"].includes(dose.status) && new Date(dose.scheduledFor).getTime() <= now + CONFIRM_EARLY_MS;
}

export type DoseRow = MedicationDose & { medicationName?: string; dosage?: string };

/**
 * Dose rows in time order with an explicit action only when the backend will
 * accept it. Future doses say when they become available instead of showing
 * a button that would fail.
 */
export function DoseList({
  doses,
  onConfirm,
  large = false,
  showMedication = false,
}: {
  doses: DoseRow[];
  onConfirm?: (dose: DoseRow) => Promise<void>;
  large?: boolean;
  showMedication?: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const sorted = [...doses].sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime());

  return (
    <ul className="flex flex-col divide-y divide-neutral-100">
      {sorted.map((dose) => {
        const meta = DOSE_STATUS_META[dose.status];
        const confirmable = Boolean(onConfirm) && canConfirmDose(dose);
        return (
          <li key={dose.id} className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2", large ? "py-3.5" : "py-2.5")}>
            <div className="min-w-0">
              {showMedication && dose.medicationName && (
                <p className={cn("font-semibold text-neutral-900", large ? "text-elder-body" : "text-body")}>
                  {dose.medicationName}
                  {dose.dosage && <span className="font-normal text-neutral-600"> · {dose.dosage}</span>}
                </p>
              )}
              <p className={cn(large ? "text-body" : "text-secondary", showMedication ? "text-neutral-600" : "font-medium text-neutral-800")}>
                {dayTime(dose.scheduledFor)}
                {dose.confirmedAt && <span className="text-neutral-500"> · taken {dayTime(dose.confirmedAt).replace(/^Today /, "")}</span>}
              </p>
            </div>
            {confirmable ? (
              <Button
                size={large ? "lg" : "sm"}
                isLoading={busy === dose.id}
                onClick={async () => {
                  setBusy(dose.id);
                  try {
                    await onConfirm!(dose);
                  } finally {
                    setBusy(null);
                  }
                }}
                aria-label={`I took ${dose.medicationName ?? "this dose"} scheduled ${dayTime(dose.scheduledFor)}`}
              >
                <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                I took it
              </Button>
            ) : (
              <Badge icon={meta.icon} label={meta.label} className={meta.badgeClass} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
