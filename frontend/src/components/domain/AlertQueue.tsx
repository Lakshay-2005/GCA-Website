"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCheck, ChevronRight, Cpu, HeartPulse, Pill, Siren, TriangleAlert, WifiOff, type LucideIcon } from "lucide-react";
import { AlertApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { Button } from "@/components/ui/Button";
import { SeverityBadge } from "@/components/ui/StatusIndicator";
import { useToast } from "@/components/ui/Toast";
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

function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.ceil((new Date(deadline).getTime() - now) / 1000);
  return <span className={cn("font-semibold tabular-nums", s <= 15 ? "text-emergency" : "text-warning")}>{s > 0 ? `${s}s to acknowledge` : "deadline passed"}</span>;
}

/**
 * Prioritised list of open alerts with the one action a caregiver needs most
 * (acknowledge) available inline; everything else is one click away.
 */
export function AlertQueue({ alerts, hrefBase, onChanged, canAcknowledge = true }: { alerts: Alert[]; hrefBase: string; onChanged: () => void; canAcknowledge?: boolean }) {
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
    <ul className="flex flex-col divide-y divide-neutral-200/70">
      {sortByPriority(alerts).map((a) => {
        const Icon = ALERT_ICON[a.type];
        const urgent = a.severity === "EMERGENCY" && isAlertOpen(a);
        const awaiting = isAlertOpen(a) && !a.acknowledgedAt && a.ackDeadlineAt && !a.trustedContactNotifiedAt;
        return (
          <li key={a.id} className={cn("flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center", urgent && "bg-emergency-light/40")}>
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-md",
                  urgent ? "bg-emergency text-white" : "bg-neutral-100 text-neutral-600",
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`${hrefBase}/${a.id}`} className="text-body font-semibold text-neutral-900 hover:underline">
                    {ALERT_TYPE_LABEL[a.type]}
                  </Link>
                  <SeverityBadge severity={a.severity} />
                </div>
                <p className="text-secondary text-neutral-700">
                  {a.elder?.user.name && <span className="font-medium">{a.elder.user.name} · </span>}
                  {dayTime(a.detectedAt)}
                </p>
                <p className="text-secondary text-neutral-600">
                  {alertStage(a)} {awaiting && a.ackDeadlineAt && <Countdown deadline={a.ackDeadlineAt} />}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2 sm:justify-end">
              {canAcknowledge && isAlertOpen(a) && !a.acknowledgedAt && (
                <Button size="sm" variant={urgent ? "emergency" : "primary"} isLoading={busy === a.id} onClick={() => void acknowledge(a)}>
                  <CheckCheck className="h-4 w-4" aria-hidden="true" />
                  Acknowledge
                </Button>
              )}
              <Link
                href={`${hrefBase}/${a.id}`}
                className="inline-flex min-h-touch items-center gap-1 rounded-md border border-neutral-200 bg-surface px-3 text-secondary font-medium text-neutral-800 hover:bg-neutral-100"
              >
                Open
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
