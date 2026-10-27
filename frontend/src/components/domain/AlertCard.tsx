import Link from "next/link";
import { Cpu, HeartPulse, Pill, Siren, TriangleAlert, WifiOff, type LucideIcon } from "lucide-react";
import { Card } from "../ui/Card";
import { SeverityBadge } from "../ui/StatusIndicator";
import { ALERT_STATUS_LABEL, ALERT_TYPE_LABEL, dayTime } from "@/lib/labels";
import type { Alert, AlertType } from "@/types/api";

const TYPE_META: Record<AlertType, { label: string; icon: LucideIcon }> = {
  FALL: { label: "Fall Detected", icon: TriangleAlert },
  SOS: { label: "SOS Triggered", icon: Siren },
  DEVICE_OFFLINE: { label: "Device Offline", icon: WifiOff },
  TELEMETRY_STALE: { label: "Telemetry Delayed", icon: WifiOff },
  HEALTH_ANOMALY: { label: "Health Anomaly", icon: HeartPulse },
  MEDICATION_MISSED: { label: "Missed Medication", icon: Pill },
  SYSTEM: { label: "System Alert", icon: Cpu },
};

export function AlertCard({ alert, href }: { alert: Alert; href: string }) {
  const meta = { ...TYPE_META[alert.type], label: ALERT_TYPE_LABEL[alert.type] };
  const Icon = meta.icon;

  return (
    <Link href={href}>
      <Card className="flex items-start gap-3.5 transition-shadow hover:shadow-raised">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-neutral-500">
          <Icon className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <p className="truncate text-card-heading text-neutral-900">{meta.label}</p>
            <SeverityBadge severity={alert.severity} />
          </div>
          {alert.elder && <p className="text-secondary text-neutral-600">{alert.elder.user.name}</p>}
          <p className="text-caption text-neutral-600">{dayTime(alert.detectedAt)}</p>
          <p className="mt-1 text-caption font-medium text-neutral-700">{ALERT_STATUS_LABEL[alert.status]}</p>
        </div>
      </Card>
    </Link>
  );
}
