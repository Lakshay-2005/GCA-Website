"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlarmClock, Check, SkipForward } from "lucide-react";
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

/** Skip and snooze are only accepted for open doses inside the due window (not once MISSED). */
export function canSkipOrSnooze(dose: MedicationDose, now = Date.now()): boolean {
  return ["UPCOMING", "DUE"].includes(dose.status) && new Date(dose.scheduledFor).getTime() <= now + CONFIRM_EARLY_MS;
}

export function isSnoozed(dose: MedicationDose, now = Date.now()): boolean {
  return Boolean(dose.snoozedUntil && new Date(dose.snoozedUntil).getTime() > now);
}

export type DoseRow = MedicationDose & { medicationName?: string; dosage?: string };

export interface DoseActions {
  onConfirm?: (dose: DoseRow) => Promise<void>;
  onSkip?: (dose: DoseRow) => Promise<void>;
  onSnooze?: (dose: DoseRow) => Promise<void>;
}

/**
 * Dose rows in time order with an explicit action only when the backend will
 * accept it. Future doses say when they become available instead of showing
 * a button that would fail.
 */
export function DoseList({
  doses,
  onConfirm,
  onSkip,
  onSnooze,
  large = false,
  showMedication = false,
}: DoseActions & {
  doses: DoseRow[];
  large?: boolean;
  showMedication?: boolean;
}) {
  const sorted = [...doses].sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime());

  return (
    <ul className="flex flex-col divide-y divide-neutral-100">
      {sorted.map((dose) => (
        <DoseRowItem key={dose.id} dose={dose} large={large} showMedication={showMedication} onConfirm={onConfirm} onSkip={onSkip} onSnooze={onSnooze} />
      ))}
    </ul>
  );
}

function DoseRowItem({ dose, large, showMedication, onConfirm, onSkip, onSnooze }: DoseActions & { dose: DoseRow; large: boolean; showMedication: boolean }) {
  const meta = DOSE_STATUS_META[dose.status];
  const confirmable = Boolean(onConfirm) && canConfirmDose(dose);
  const done = dose.status === "TAKEN" || dose.status === "DELAYED";

  return (
    <li className={cn("flex flex-col gap-3", large ? "py-4" : "py-3")}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className={cn(
              "flex shrink-0 items-center justify-center rounded-full transition-colors",
              large ? "h-10 w-10" : "h-8 w-8",
              done ? "bg-success text-white" : dose.status === "MISSED" ? "bg-emergency-light text-emergency" : "bg-neutral-100 text-neutral-500",
            )}
          >
            {done ? <Check className="h-[55%] w-[55%]" strokeWidth={3} /> : <meta.icon className="h-[50%] w-[50%]" strokeWidth={2.25} />}
          </span>
          <div className="min-w-0">
            {showMedication && dose.medicationName && (
              <p className={cn("font-bold text-neutral-900", large ? "text-elder-body" : "text-[15px]")}>
                {dose.medicationName}
                {dose.dosage && <span className="font-normal text-neutral-500"> · {dose.dosage}</span>}
              </p>
            )}
            <p className={cn("tabular", large ? "text-[17px]" : "text-[14px]", showMedication ? "text-neutral-500" : "font-semibold text-neutral-800")}>
              {dayTime(dose.scheduledFor)}
              {dose.confirmedAt && done && <span> · taken {dayTime(dose.confirmedAt).replace(/^Today /, "")}</span>}
              {isSnoozed(dose) && <span> · reminding again {dayTime(dose.snoozedUntil).replace(/^Today /, "")}</span>}
              {!confirmable && <span className="sm:hidden"> · {meta.label}</span>}
            </p>
          </div>
        </div>
        {!confirmable && <Badge icon={meta.icon} label={meta.label} className={cn("hidden shrink-0 sm:inline-flex", meta.badgeClass)} />}
      </div>
      {confirmable && <DoseActionsBar dose={dose} large={large} onConfirm={onConfirm!} onSkip={onSkip} onSnooze={onSnooze} />}
    </li>
  );
}

/** "I took it" is the primary action; snooze and skip are secondary, and skip asks once more. */
export function DoseActionsBar({
  dose,
  large,
  onConfirm,
  onSkip,
  onSnooze,
}: {
  dose: DoseRow;
  large: boolean;
  onConfirm: (dose: DoseRow) => Promise<void>;
  onSkip?: (dose: DoseRow) => Promise<void>;
  onSnooze?: (dose: DoseRow) => Promise<void>;
}) {
  const [busy, setBusy] = useState<"confirm" | "skip" | "snooze" | null>(null);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const secondary = canSkipOrSnooze(dose);
  const run = (kind: "confirm" | "skip" | "snooze", fn?: (d: DoseRow) => Promise<void>) => async () => {
    if (!fn) return;
    setBusy(kind);
    try {
      await fn(dose);
    } finally {
      setBusy(null);
      setConfirmSkip(false);
    }
  };
  const size = large ? "elder" : "md";
  const label = dose.medicationName ?? "this dose";

  return (
    <AnimatePresence mode="wait" initial={false}>
      {confirmSkip ? (
        <motion.div
          key="skip"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}
          className="flex flex-col gap-2 rounded-2xl bg-neutral-100 p-3 sm:flex-row sm:items-center"
        >
          <p className={cn("flex-1 font-semibold text-neutral-800", large ? "text-[18px]" : "text-[14px]")}>Skip {label}? Your caregiver will see it was skipped.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" size={large ? "lg" : "sm"} onClick={() => setConfirmSkip(false)} disabled={busy !== null}>
              Keep it
            </Button>
            <Button variant="primary" size={large ? "lg" : "sm"} onClick={run("skip", onSkip)} isLoading={busy === "skip"}>
              Yes, skip
            </Button>
          </div>
        </motion.div>
      ) : (
        <motion.div
          key="actions"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}
          className={cn("grid gap-2", secondary && (onSkip || onSnooze) ? "grid-cols-[1fr_auto_auto]" : "grid-cols-1")}
        >
          <Button size={size} onClick={run("confirm", onConfirm)} isLoading={busy === "confirm"} disabled={busy !== null && busy !== "confirm"} aria-label={`I took ${label} scheduled ${dayTime(dose.scheduledFor)}`}>
            <Check className="h-5 w-5" strokeWidth={2.75} aria-hidden="true" />
            I took it
          </Button>
          {secondary && onSnooze && (
            <Button variant="secondary" size={size} onClick={run("snooze", onSnooze)} isLoading={busy === "snooze"} disabled={busy !== null && busy !== "snooze"} aria-label={`Remind me about ${label} in 10 minutes`} title="Remind me in 10 minutes">
              <AlarmClock className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
              <span className="hidden sm:inline">10 min</span>
            </Button>
          )}
          {secondary && onSkip && (
            <Button variant="ghost" size={size} onClick={() => setConfirmSkip(true)} disabled={busy !== null} aria-label={`Skip ${label}`} title="Skip this dose">
              <SkipForward className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
              <span className="hidden sm:inline">Skip</span>
            </Button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
