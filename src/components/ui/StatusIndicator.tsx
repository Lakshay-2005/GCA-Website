import { Badge } from "./Badge";
import { DEVICE_FRESHNESS_META, SEVERITY_META } from "@/lib/severity";
import type { AlertSeverity, DeviceFreshness } from "@/types/api";

export function SeverityBadge({ severity }: { severity: AlertSeverity }) {
  const meta = SEVERITY_META[severity];
  return <Badge icon={meta.icon} label={meta.label} className={meta.badgeClass} />;
}

export function DeviceFreshnessBadge({ freshness }: { freshness: DeviceFreshness }) {
  const meta = DEVICE_FRESHNESS_META[freshness];
  return <Badge icon={meta.icon} label={meta.label} className={meta.badgeClass} />;
}

/** A minimal dot + label indicator for tight spaces (table cells, inline rows). */
export function DeviceFreshnessDot({ freshness }: { freshness: DeviceFreshness }) {
  const meta = DEVICE_FRESHNESS_META[freshness];
  return (
    <span className="inline-flex items-center gap-1.5 text-secondary font-medium text-neutral-700">
      <span className={`h-2 w-2 rounded-pill ${meta.dotClass}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}
