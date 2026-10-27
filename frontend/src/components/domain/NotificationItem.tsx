import { Bell, CheckCircle2, Cpu, MessageCircle, Mic, Pill, Siren, WifiOff, type LucideIcon } from "lucide-react";
import { cn, timeAgo } from "@/lib/utils";
import { SEVERITY_META } from "@/lib/severity";
import type { AppNotification, NotificationType } from "@/types/api";

const TYPE_ICON: Record<NotificationType, LucideIcon> = {
  FALL_DETECTED: Siren,
  SOS_TRIGGERED: Siren,
  CAREGIVER_UNRESPONSIVE: Siren,
  EMERGENCY_ESCALATION: Siren,
  DEVICE_OFFLINE: WifiOff,
  DEVICE_CONNECTION_ISSUE: WifiOff,
  TELEMETRY_STALE: WifiOff,
  HEALTH_ANOMALY: Bell,
  MEDICATION_REMINDER: Pill,
  MEDICATION_MISSED: Pill,
  CAREGIVER_MESSAGE: MessageCircle,
  VOICE_REMINDER: Mic,
  EMERGENCY_CONFIRMATION: CheckCircle2,
  WEEKLY_REPORT: Cpu,
  SYSTEM: Bell,
};

export function NotificationItem({ notification, onClick }: { notification: AppNotification; onClick?: () => void }) {
  const Icon = TYPE_ICON[notification.type] ?? Bell;
  const meta = SEVERITY_META[notification.severity];

  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full min-h-touch items-start gap-3 rounded-card border px-4 py-3.5 text-left transition-colors",
        notification.isRead ? "border-neutral-200 bg-surface hover:bg-neutral-50" : "border-primary/20 bg-primary-light/40 hover:bg-primary-light/60",
      )}
    >
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-pill", meta.badgeClass)}>
        <Icon className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-body", notification.isRead ? "font-normal text-neutral-800" : "font-semibold text-neutral-900")}>{notification.title}</p>
        <p className="text-secondary text-neutral-600">{notification.body}</p>
        <p className="mt-1 text-caption text-neutral-400">{timeAgo(notification.createdAt)}</p>
      </div>
      {!notification.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-pill bg-primary" aria-hidden="true" />}
    </button>
  );
}
