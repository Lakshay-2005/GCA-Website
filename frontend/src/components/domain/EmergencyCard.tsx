import Link from "next/link";
import { Siren } from "lucide-react";
import { Button } from "../ui/Button";
import { ALERT_TYPE_LABEL, alertStage, dayTime } from "@/lib/labels";
import type { Alert } from "@/types/api";

const EVENT_LABEL: Record<string, string> = ALERT_TYPE_LABEL;

/**
 * Emergency banner — a soft red surface with a controlled accent, not a full
 * red takeover of the interface. Always communicates severity, event, elder,
 * time, and the required action together (color + icon + text — docs/12 §4,
 * docs/13 §38). Rendered only by callers that have an active emergency.
 */
export function EmergencyCard({ alert, viewHref }: { alert: Alert; viewHref: string }) {
  return (
    <div className="flex flex-col gap-4 rounded-container border border-emergency/25 bg-emergency-light/60 p-4 sm:flex-row sm:items-center sm:p-5">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-pill bg-emergency text-white shadow-xs">
          <Siren className="h-6 w-6" strokeWidth={2.25} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-overline text-emergency">EMERGENCY</p>
          <p className="text-card-heading font-bold text-neutral-900">{EVENT_LABEL[alert.type] ?? alert.type}</p>
          <p className="text-secondary text-neutral-600">
            {alert.elder && <span className="font-medium text-neutral-700">{alert.elder.user.name} · </span>}
            Detected {dayTime(alert.detectedAt)}
          </p>
          <p className="mt-1 text-secondary font-medium text-neutral-800" aria-live="polite">
            {alertStage(alert)}
          </p>
        </div>
      </div>
      <Link href={viewHref} className="shrink-0">
        <Button variant="emergency" size="md" fullWidth className="sm:w-auto">
          View details
        </Button>
      </Link>
    </div>
  );
}
