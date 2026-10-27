"use client";

import { useMemo } from "react";
import { MedicationApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { useToast } from "@/components/ui/Toast";
import type { DoseActions, DoseRow } from "@/components/domain/DoseList";

/** Taken / Snooze / Skip with consistent feedback; `reload` refreshes the caller's data. */
export function useDoseActions(reload: () => void): Required<DoseActions> {
  const { showToast } = useToast();
  return useMemo(() => {
    const fail = (err: unknown) => showToast(err instanceof ApiClientError ? err.message : "Could not save that. Please try again.", "error");
    const name = (d: DoseRow) => d.medicationName ?? "Medicine";
    return {
      onConfirm: async (d) => {
        try {
          await MedicationApi.confirm(d.medicationId, d.id);
          showToast(`${name(d)} recorded as taken.`, "success");
          reload();
        } catch (err) {
          fail(err);
        }
      },
      onSnooze: async (d) => {
        try {
          await MedicationApi.snooze(d.medicationId, d.id, 10);
          showToast(`We'll remind you about ${name(d)} in 10 minutes.`, "info");
          reload();
        } catch (err) {
          fail(err);
        }
      },
      onSkip: async (d) => {
        try {
          await MedicationApi.skip(d.medicationId, d.id);
          showToast(`${name(d)} marked as skipped.`, "info");
          reload();
        } catch (err) {
          fail(err);
        }
      },
    };
  }, [reload, showToast]);
}
