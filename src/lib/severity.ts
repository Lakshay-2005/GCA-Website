import {
  AlarmClock,
  CheckCircle2,
  Clock,
  Info,
  OctagonAlert,
  TriangleAlert,
  WifiOff,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { AlertSeverity, DeviceFreshness, MedicationDoseStatus } from "@/types/api";

/**
 * Central severity/status → icon+label+color mapping (docs/12 §4, §11, §15).
 * Emergency/status information must never depend on color alone — every
 * consumer renders the icon and label together with the color.
 */
export const SEVERITY_META: Record<AlertSeverity, { label: string; icon: LucideIcon; badgeClass: string; textClass: string; solidClass: string }> = {
  INFORMATIONAL: { label: "Informational", icon: Info, badgeClass: "bg-info-light text-info", textClass: "text-info", solidClass: "bg-info" },
  WARNING: { label: "Warning", icon: TriangleAlert, badgeClass: "bg-warning-light text-warning", textClass: "text-warning", solidClass: "bg-warning" },
  CRITICAL: { label: "Critical", icon: TriangleAlert, badgeClass: "bg-warning-light text-warning", textClass: "text-warning", solidClass: "bg-warning" },
  EMERGENCY: { label: "Emergency", icon: OctagonAlert, badgeClass: "bg-emergency-light text-emergency", textClass: "text-emergency", solidClass: "bg-emergency" },
};

export const DEVICE_FRESHNESS_META: Record<DeviceFreshness, { label: string; icon: LucideIcon; badgeClass: string; dotClass: string }> = {
  ONLINE: { label: "Online", icon: CheckCircle2, badgeClass: "bg-success-light text-success", dotClass: "bg-success" },
  STALE: { label: "Stale", icon: Clock, badgeClass: "bg-warning-light text-warning", dotClass: "bg-warning" },
  OFFLINE: { label: "Offline", icon: WifiOff, badgeClass: "bg-neutral-200 text-neutral-600", dotClass: "bg-neutral-400" },
};

export const DOSE_STATUS_META: Record<MedicationDoseStatus, { label: string; icon: LucideIcon; badgeClass: string }> = {
  UPCOMING: { label: "Upcoming", icon: Clock, badgeClass: "bg-neutral-100 text-neutral-600" },
  DUE: { label: "Due", icon: AlarmClock, badgeClass: "bg-info-light text-info" },
  TAKEN: { label: "Taken", icon: CheckCircle2, badgeClass: "bg-success-light text-success" },
  DELAYED: { label: "Delayed", icon: Clock, badgeClass: "bg-warning-light text-warning" },
  MISSED: { label: "Missed", icon: XCircle, badgeClass: "bg-emergency-light text-emergency" },
};
