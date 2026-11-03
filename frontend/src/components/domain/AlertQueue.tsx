"use client";

import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { CheckCheck, ChevronRight, Cpu, HeartPulse, Pill, Siren, TriangleAlert, WifiOff, type LucideIcon } from "lucide-react";
import { AlertApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { Button } from "@/components/ui/Button";
import { SeverityBadge } from "@/components/ui/StatusIndicator";
import { useToast } from "@/components/ui/Toast";
import { useCountdown } from "@/hooks/useCountdown";
import { ALERT_TYPE_LABEL, alertStage, dayTime, isAlertOpen } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { Alert, AlertSeverity, AlertType } from "@/types/api";

export const ALERT_ICON: Record<AlertType, LucideIcon> = {
  FALL: TriangleAlert,
  SOS: Siren,
  DEVICE_OFFLINE: WifiOff,
  TELEMETRY_STALE: WifiOff,
  HEALTH_ANOMALY: HeartPulse,
  MEDICATION_MISSED: Pill,
  SYSTEM: Cpu,
};

const RANK: Record<AlertSeverity, number> = { EMERGENCY: 0, CRITICAL: 1, WARNING: 2, INFORMATIONAL: 3 };

export function sortByPriority(alerts: Alert[]): Alert[] {
  return [...alerts].sort((a, b) => RANK[a.severity] - RANK[b.severity] || new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime());
}

export function AckCountdown({ deadline }: { deadline: string }) {
  const left = useCountdown(deadline);
  return (
    <span className={cn("tabular rounded-full px-2 py-0.5 text-[12px] font-bold", left ? "bg-emergency text-white" : "bg-neutral-200 text-neutral-700")}>
      {left ? `${left} to ack` : "deadline passed"}
    </span>
  );
}

/**
 * Prioritised list of open alerts with the one action a caregiver needs most
 * (acknowledge) available inline. With `onSelect`, a row click selects it for a
 * side detail pane (laptop) instead of navigating.
 */
export function AlertQueue({
  alerts,
  hrefBase,
  onChanged,
  canAcknowledge = true,
  selectedId,
  onSelect,
}: {
  alerts: Alert[];
  hrefBase: string;
  onChanged: () => void;
  canAcknowledge?: boolean;
  selectedId?: string | null;
  onSelect?: (a: Alert) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const { showToast } = useToast();

  async function acknowledge(a: Alert) {
    setBusy(a.id);
    try {
      await AlertApi.acknowledge(a.id);
      showToast("Acknowledged. Resolve it once the situation is handled.", "success");
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not acknowledge.", "error");
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  return (
    <ul className="flex flex-col gap-2">
      <AnimatePresence initial={false}>
        {sortByPriority(alerts).map((a) => {
          const Icon = ALERT_ICON[a.type];
          const urgent = a.severity === "EMERGENCY" && isAlertOpen(a);
          const awaiting = isAlertOpen(a) && !a.acknowledgedAt && a.ackDeadlineAt && !a.trustedContactNotifiedAt;
          const selected = selectedId === a.id;
          return (
            <motion.li
              key={a.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={onSelect ? () => onSelect(a) : undefined}
              className={cn(
                "group relative flex flex-col gap-3 rounded-[18px] border p-4 transition-colors sm:flex-row sm:items-center",
                onSelect && "cursor-pointer",
                selected
                  ? "border-primary/50 bg-primary-light/50 ring-1 ring-primary/30"
                  : urgent
                    ? "border-emergency/30 bg-emergency-light/50 hover:border-emergency/50"
                    : "border-neutral-200/80 bg-surface hover:border-neutral-300",
              )}
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px]", urgent ? "bg-emergency text-white shadow-inset-hi" : "bg-neutral-100 text-neutral-600")}>
                  <Icon className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`${hrefBase}/${a.id}`}
                      onClick={(e) => onSelect && e.preventDefault()}
                      data-no-progress={onSelect ? "" : undefined}
                      className="text-[15px] font-bold text-neutral-900 hover:underline"
                    >
                      {ALERT_TYPE_LABEL[a.type]}
                    </Link>
                    <SeverityBadge severity={a.severity} />
                    {awaiting && a.ackDeadlineAt && <AckCountdown deadline={a.ackDeadlineAt} />}
                  </div>
                  <p className="text-[13.5px] text-neutral-600">
                    {a.elder?.user.name && <span className="font-semibold text-neutral-800">{a.elder.user.name} · </span>}
                    {dayTime(a.detectedAt)}
                  </p>
                  <p className="text-[13.5px] text-neutral-500">{alertStage(a)}</p>
                </div>
              </div>
              <div className="flex shrink-0 gap-2 sm:justify-end" onClick={(e) => e.stopPropagation()}>
                {canAcknowledge && isAlertOpen(a) && !a.acknowledgedAt && (
                  <Button size="sm" variant={urgent ? "emergency" : "primary"} isLoading={busy === a.id} onClick={() => void acknowledge(a)}>
                    <CheckCheck className="h-4 w-4" aria-hidden="true" />
                    Acknowledge
                  </Button>
                )}
                {!onSelect && (
                  <Link
                    href={`${hrefBase}/${a.id}`}
                    className="pressable inline-flex min-h-[40px] items-center gap-1 rounded-[10px] border border-neutral-200 bg-surface px-3 text-[14px] font-semibold text-neutral-800 hover:bg-neutral-100"
                  >
                    Open
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}
