"use client";

import { useCallback } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  HeartPulse,
  Pill,
  ShieldCheck,
  Siren,
  TriangleAlert,
  UserPlus,
  Users,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { SeverityBadge, DeviceFreshnessDot } from "@/components/ui/StatusIndicator";
import { Avatar } from "@/components/ui/Avatar";
import { SEVERITY_META } from "@/lib/severity";
import { cn, timeAgo } from "@/lib/utils";
import type { AlertSeverity, CaregiverDashboard } from "@/types/api";

type DashboardElder = CaregiverDashboard["elders"][number];

/**
 * docs/13 §15 Caregiver Dashboard — composed as: emergency/critical status hero,
 * a slim stat strip, elders-needing-attention + roster, and a recent-activity
 * feed — not a uniform stack of same-weight cards (docs redesign priority §13).
 */
export default function CaregiverDashboardPage() {
  const { data, isLoading, error, reload } = useFetch<CaregiverDashboard>(() => ElderApi.caregiverDashboard(), []);
  useRealtimeEvent("alert.created", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.updated", useCallback(() => reload(), [reload]));
  useRealtimeEvent("device.updated", useCallback(() => reload(), [reload]));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-page-heading text-neutral-900">Dashboard</h1>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload}>
        {(dashboard) => {
          const criticalElders = dashboard.elders.filter(
            (e) => e.highestActiveSeverity === "EMERGENCY" || e.highestActiveSeverity === "CRITICAL",
          );
          const attentionElders = dashboard.elders.filter(
            (e) => e.activeAlertCount > 0 && !criticalElders.includes(e),
          );
          const offlineElders = dashboard.elders.filter((e) => e.device?.freshness === "OFFLINE" && e.activeAlertCount === 0);
          const okElders = dashboard.elders.filter(
            (e) => !criticalElders.includes(e) && !attentionElders.includes(e) && !offlineElders.includes(e),
          );

          return (
            <>
              {criticalElders.length > 0 ? (
                <EmergencyHero elders={criticalElders} />
              ) : (
                <AllClearHero totalElders={dashboard.summary.totalElders} />
              )}

              <StatStrip summary={dashboard.summary} />

              {dashboard.elders.length === 0 ? (
                <Card className="flex flex-col items-center gap-2 py-10 text-center">
                  <UserPlus className="h-8 w-8 text-neutral-300" strokeWidth={1.75} aria-hidden="true" />
                  <p className="text-body text-neutral-600">No elders assigned yet.</p>
                  <Link href="/caregiver/elders" className="text-secondary font-semibold text-primary">
                    Add an elder
                  </Link>
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                  <div className="flex flex-col gap-6 lg:col-span-2">
                    {(attentionElders.length > 0 || offlineElders.length > 0) && (
                      <section>
                        <h2 className="mb-2.5 text-section-heading text-neutral-900">Needs Attention</h2>
                        <div className="flex flex-col divide-y divide-neutral-100 rounded-card border border-neutral-200 bg-surface">
                          {[...attentionElders, ...offlineElders].map((elder) => (
                            <ElderRow key={elder.id} elder={elder} />
                          ))}
                        </div>
                      </section>
                    )}

                    <section>
                      <h2 className="mb-2.5 text-section-heading text-neutral-900">Your Elders</h2>
                      <div className="flex flex-col divide-y divide-neutral-100 rounded-card border border-neutral-200 bg-surface">
                        {[...criticalElders, ...okElders].map((elder) => (
                          <ElderRow key={elder.id} elder={elder} />
                        ))}
                      </div>
                    </section>
                  </div>

                  <RecentActivity items={dashboard.recentActivity} />
                </div>
              )}
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}

function EmergencyHero({ elders }: { elders: DashboardElder[] }) {
  const isEmergency = elders.some((e) => e.highestActiveSeverity === "EMERGENCY");
  return (
    <Card
      elevated
      className={cn(
        "flex flex-col gap-3 border-2 sm:flex-row sm:items-center sm:justify-between",
        isEmergency ? "border-emergency bg-emergency-light/60" : "border-warning bg-warning-light/60",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-md",
            isEmergency ? "bg-emergency text-white" : "bg-warning text-white",
          )}
        >
          <Siren className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
        </span>
        <div>
          <p className={cn("text-card-heading", isEmergency ? "text-emergency" : "text-warning")}>
            {elders.length} elder{elders.length > 1 ? "s" : ""} need{elders.length > 1 ? "" : "s"} immediate attention
          </p>
          <p className="text-secondary text-neutral-700">{elders.map((e) => e.name).join(", ")}</p>
        </div>
      </div>
      <Link
        href={`/caregiver/alerts?severity=${isEmergency ? "EMERGENCY" : "CRITICAL"}`}
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-md px-4 py-2.5 text-secondary font-semibold text-white",
          isEmergency ? "bg-emergency hover:bg-emergency-hover" : "bg-warning hover:opacity-90",
        )}
      >
        View Alerts
        <ChevronRight className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
      </Link>
    </Card>
  );
}

function AllClearHero({ totalElders }: { totalElders: number }) {
  return (
    <Card elevated className="flex items-center gap-3 border-success/20 bg-success-light/50">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-success text-white">
        <ShieldCheck className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
      </span>
      <div>
        <p className="text-card-heading text-success">All clear</p>
        <p className="text-secondary text-neutral-600">
          {totalElders === 0 ? "No elders assigned yet." : `No emergency or critical alerts across ${totalElders} elder(s).`}
        </p>
      </div>
    </Card>
  );
}

function StatStrip({ summary }: { summary: CaregiverDashboard["summary"] }) {
  const stats: { label: string; value: number; icon: LucideIcon; tone?: "emergency" | "warning" }[] = [
    { label: "Elders", value: summary.totalElders, icon: Users },
    { label: "Emergency", value: summary.emergencyAlerts, icon: Siren, tone: "emergency" },
    { label: "Critical", value: summary.criticalAlerts, icon: TriangleAlert, tone: "warning" },
    { label: "Offline devices", value: summary.devicesOffline, icon: WifiOff, tone: "warning" },
    { label: "Medication due/missed", value: summary.medicationsNeedingAttention, icon: Pill, tone: "warning" },
  ];

  return (
    <div className="flex flex-wrap items-stretch gap-x-6 gap-y-3 rounded-card border border-neutral-200 bg-surface px-4 py-3.5 sm:gap-x-8">
      {stats.map((stat) => {
        const isAttention = stat.tone && stat.value > 0;
        const colorClass = isAttention ? (stat.tone === "emergency" ? "text-emergency" : "text-warning") : "text-neutral-900";
        return (
          <div key={stat.label} className="flex items-center gap-2.5">
            <stat.icon className={cn("h-4 w-4", isAttention ? colorClass : "text-neutral-400")} strokeWidth={2} aria-hidden="true" />
            <span className={cn("text-stat-sm", colorClass)}>{stat.value}</span>
            <span className="text-caption text-neutral-500">{stat.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function ElderRow({ elder }: { elder: DashboardElder }) {
  return (
    <Link href={`/caregiver/elders/${elder.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-neutral-50">
      <Avatar name={elder.name} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-body font-semibold text-neutral-900">{elder.name}</p>
          {elder.highestActiveSeverity && <SeverityBadge severity={elder.highestActiveSeverity} />}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-secondary text-neutral-500">
          {elder.device ? (
            <>
              <span className="flex items-center gap-1">
                <HeartPulse className="h-3.5 w-3.5 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                {elder.device.lastHeartRate ?? "—"} BPM
              </span>
              <span>SpO₂ {elder.device.lastSpo2 ?? "—"}%</span>
              <DeviceFreshnessDot freshness={elder.device.freshness} />
              {elder.device.lastTelemetryAt && <span>Updated {timeAgo(elder.device.lastTelemetryAt)}</span>}
            </>
          ) : (
            <span className="text-neutral-400">No device assigned</span>
          )}
        </div>
      </div>
      {elder.activeAlertCount > 0 && (
        <span className="shrink-0 text-caption font-semibold text-emergency">{elder.activeAlertCount} active</span>
      )}
      <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300" strokeWidth={2} aria-hidden="true" />
    </Link>
  );
}

function RecentActivity({ items }: { items: CaregiverDashboard["recentActivity"] }) {
  return (
    <section>
      <h2 className="mb-2.5 text-section-heading text-neutral-900">Recent Activity</h2>
      <Card padding="none">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <Activity className="h-6 w-6 text-neutral-300" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-secondary text-neutral-500">No recent alerts.</p>
          </div>
        ) : (
          <ol className="flex flex-col divide-y divide-neutral-100">
            {items.map((item) => {
              const meta = SEVERITY_META[item.severity as AlertSeverity];
              const Icon = item.status === "RESOLVED" ? CheckCircle2 : meta.icon;
              return (
                <li key={item.id}>
                  <Link href={`/caregiver/alerts/${item.id}`} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-neutral-50">
                    <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", meta.textClass)} strokeWidth={2} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-secondary font-medium text-neutral-900">
                        {item.elderName} — {item.type.replace(/_/g, " ")}
                      </p>
                      <p className="text-caption text-neutral-500">
                        {item.status.replace(/_/g, " ")} · {timeAgo(item.detectedAt)}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </section>
  );
}
