"use client";

import { useCallback } from "react";
import Link from "next/link";
import { ChevronRight, HeartPulse, Siren, TriangleAlert, UserPlus, Users, WifiOff, type LucideIcon } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { SeverityBadge, DeviceFreshnessDot } from "@/components/ui/StatusIndicator";
import { Avatar } from "@/components/ui/Avatar";
import { cn, timeAgo } from "@/lib/utils";
import type { CaregiverDashboard } from "@/types/api";

/** docs/13 §15 Caregiver Dashboard. Priority: Emergency > Critical > Elders needing attention > Medication > Device > Activity. */
export default function CaregiverDashboardPage() {
  const { data, isLoading, error, reload } = useFetch<CaregiverDashboard>(() => ElderApi.caregiverDashboard(), []);
  useRealtimeEvent("alert.created", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.updated", useCallback(() => reload(), [reload]));
  useRealtimeEvent("device.updated", useCallback(() => reload(), [reload]));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-page-heading text-neutral-900">Dashboard</h1>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload}>
        {(dashboard) => (
          <>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <SummaryTile label="Elders" value={dashboard.summary.totalElders} icon={Users} />
              <SummaryTile label="Emergency" value={dashboard.summary.emergencyAlerts} icon={Siren} tone="emergency" />
              <SummaryTile label="Critical" value={dashboard.summary.criticalAlerts} icon={TriangleAlert} tone="warning" />
              <SummaryTile label="Offline" value={dashboard.summary.devicesOffline} icon={WifiOff} tone="warning" />
            </div>

            <div>
              <h2 className="mb-3 text-section-heading text-neutral-900">Your Elders</h2>
              {dashboard.elders.length === 0 ? (
                <Card className="flex flex-col items-center gap-2 py-10 text-center">
                  <UserPlus className="h-8 w-8 text-neutral-300" strokeWidth={1.75} aria-hidden="true" />
                  <p className="text-body text-neutral-600">No elders assigned yet.</p>
                  <Link href="/caregiver/elders" className="text-secondary font-semibold text-primary">
                    Add an elder
                  </Link>
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {dashboard.elders.map((elder) => (
                    <Link key={elder.id} href={`/caregiver/elders/${elder.id}`}>
                      <Card className="transition-shadow hover:shadow-raised">
                        <div className="flex items-start gap-3">
                          <Avatar name={elder.name} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-card-heading text-neutral-900">{elder.name}</p>
                              <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300" strokeWidth={2} aria-hidden="true" />
                            </div>
                            {elder.highestActiveSeverity && (
                              <div className="mt-1">
                                <SeverityBadge severity={elder.highestActiveSeverity} />
                              </div>
                            )}
                          </div>
                        </div>

                        {elder.device ? (
                          <div className="mt-3.5 flex items-center justify-between border-t border-neutral-100 pt-3">
                            <span className="flex items-center gap-3 text-secondary text-neutral-600">
                              <span className="flex items-center gap-1">
                                <HeartPulse className="h-3.5 w-3.5 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                                {elder.device.lastHeartRate ?? "—"}
                              </span>
                              <span>SpO₂ {elder.device.lastSpo2 ?? "—"}%</span>
                            </span>
                            <DeviceFreshnessDot freshness={elder.device.freshness} />
                          </div>
                        ) : (
                          <p className="mt-3.5 border-t border-neutral-100 pt-3 text-secondary text-neutral-400">No device assigned</p>
                        )}
                        {elder.activeAlertCount > 0 && (
                          <p className="mt-2 text-caption font-semibold text-emergency">{elder.activeAlertCount} active alert(s)</p>
                        )}
                        {elder.device?.lastTelemetryAt && (
                          <p className="mt-1 text-caption text-neutral-400">Updated {timeAgo(elder.device.lastTelemetryAt)}</p>
                        )}
                      </Card>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}

function SummaryTile({ label, value, icon: Icon, tone }: { label: string; value: number; icon: LucideIcon; tone?: "emergency" | "warning" }) {
  const isAttention = tone && value > 0;
  return (
    <Card padding="compact" className={cn(isAttention && tone === "emergency" && "border-emergency/25 bg-emergency-light/40", isAttention && tone === "warning" && "border-warning/25 bg-warning-light/40")}>
      <Icon
        className={cn("mb-2 h-4 w-4", isAttention ? (tone === "emergency" ? "text-emergency" : "text-warning") : "text-neutral-400")}
        strokeWidth={2}
        aria-hidden="true"
      />
      <p className={cn("text-stat-sm", isAttention ? (tone === "emergency" ? "text-emergency" : "text-warning") : "text-neutral-900")}>{value}</p>
      <p className="text-caption text-neutral-500">{label}</p>
    </Card>
  );
}
